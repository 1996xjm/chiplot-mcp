import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { powershell } from "./path.mjs";
import { fail, checkSignal } from "./errors.mjs";

const run = promisify(execFile);
const apple = "/usr/bin/osascript";
const linux = ["/usr/bin/zenity","/usr/bin/kdialog"].find(p=>existsSync(p));
const program = process.platform==="darwin" ? (process.env.SSH_CONNECTION ? null : apple) : process.platform==="win32" ? powershell :
  (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) && linux;
export const hasPicker = Boolean(program && existsSync(program));

const pickMac = 'on run args\ntry\nreturn POSIX path of (choose file with prompt "ChiPlot" of type args)\non error number -128\nreturn ""\nend try\nend run';
const askMac = 'on run args\ntry\ndisplay dialog (item 1 of args) with title "ChiPlot" buttons {"取消","允许"} default button 1 cancel button 1\nreturn "yes"\non error number -128\nreturn ""\nend try\nend run';
const win = 'Add-Type -AssemblyName System.Windows.Forms;[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);';
const pickWin = win+'$p=New-Object Windows.Forms.OpenFileDialog;$p.Filter="ChiPlot|"+$env:CHIPLOT_PROMPT;if($p.ShowDialog() -eq "OK"){$p.FileName}';
const askWin = win+'if([Windows.Forms.MessageBox]::Show($env:CHIPLOT_PROMPT,"ChiPlot","YesNo","Question","Button2") -eq "Yes"){"yes"}';

// Standard Additions filters by Uniform Type Identifier. A bare extension
// such as "xlsx" can leave even valid Excel workbooks greyed out.
const macTypes = {
  xlsx: "org.openxmlformats.spreadsheetml.sheet",
  csv: "public.comma-separated-values-text",
  tsv: "public.tab-separated-values-text",
  json: "public.json"
};

export function macPickerTypes(formats) {
  return formats.map(ext => {
    if (!Object.hasOwn(macTypes, ext)) fail("FILE_TYPE_UNSUPPORTED");
    return macTypes[ext];
  });
}

async function native(signal, formats, question) {
  const unavailable = formats ? "FILE_PICKER_UNAVAILABLE" : "FILE_CONFIRMATION_REQUIRED";
  if (!hasPicker) fail(unavailable);
  const filter=formats?.map(ext=>"*."+ext);
  const options={signal,timeout:45000,windowsHide:true,maxBuffer:65536};
  let args;
  if (program===apple) args=formats ? ["-e",pickMac,...macPickerTypes(formats)] : ["-e",askMac,question];
  else if (program===powershell) {
    options.env={...process.env,CHIPLOT_PROMPT:filter?.join(";")??question};
    args=["-NoProfile","-STA","-NonInteractive","-Command",formats?pickWin:askWin];
  } else if (program.endsWith("zenity")) {
    args=formats ? ["--file-selection","--title=ChiPlot","--file-filter="+filter.join(" ")] :
      ["--question","--no-markup","--default-cancel","--title=ChiPlot","--text="+question];
  } else args=formats ? ["--getopenfilename",".",filter.join(" ")] :
    ["--yesno",question.replaceAll("&","&amp;").replaceAll("<","&lt;"),"--defaultno"];
  try {
    const {stdout}=await run(program,args,options);
    const value=stdout.replace(/\r?\n$/,"");
    return !formats && program===linux ? "yes" : value;
  } catch (e) {
    checkSignal(signal);
    if (e.code===1 && program===linux) return "";
    fail(unavailable);
  }
}

export function dialogs(server, system=native) {
  const form=()=> {
    const cap=server?.getClientCapabilities()?.elicitation;
    return !!cap && (cap.form!==undefined || Object.keys(cap).length===0);
  };
  return {
    get interactive() { return hasPicker || form(); },
    async pick(formats, signal) {
      const picked=await system(signal,formats);
      checkSignal(signal);
      if (!picked) fail("FILE_SELECTION_CANCELLED");
      return picked;
    },
    async confirm(kind, target, signal) {
      const message=(kind==="json" ? "ChiPlot 申请读取以下 JSON 以恢复绘图" :
        "ChiPlot 申请向以下目录保存文件，重名自动编号") + "\n\n"+target+"\n\n仅本次画布连接有效。";
      let allowed;
      if (form()) {
        try {
          const result=await server.elicitInput({mode:"form",message,requestedSchema:{
            type:"object",properties:{allow:{type:"boolean",title:"允许本次连接访问",default:false}},required:["allow"]
          }},{signal,timeout:45000});
          allowed=result.action==="accept" && result.content?.allow===true;
        } catch {
          checkSignal(signal);
          fail("FILE_CONFIRMATION_REQUIRED");
        }
      } else allowed=await system(signal,null,message)==="yes";
      checkSignal(signal);
      if (!allowed) fail("FILE_PERMISSION_DENIED");
    },
    async roots(signal) {
      if (!server?.getClientCapabilities()?.roots) return;
      try {
        const {roots}=await server.listRoots({},{signal,timeout:5000});
        return roots.map(r=>r.uri);
      } catch {
        checkSignal(signal);
        fail("FILE_ACCESS_DENIED");
      }
    }
  };
}
