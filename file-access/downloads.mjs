import { execFileSync } from "node:child_process";
import { accessSync, constants, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { inspectPath, localPath, powershell } from "./path.mjs";
import { fail } from "./errors.mjs";

function systemDownloads() {
  const opts={timeout:4000,windowsHide:true,encoding:"utf8",stdio:["ignore","pipe","ignore"]};
  if (process.platform==="darwin")
    return execFileSync("/usr/bin/osascript",["-l","JavaScript","-e",
      'ObjC.import("Foundation"); $.NSFileManager.defaultManager.URLsForDirectoryInDomains($.NSDownloadsDirectory,$.NSUserDomainMask).firstObject.path.js'],opts).trimEnd();
  if (process.platform==="win32") {
    const script="[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);"+
      "(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders').'{374DE290-123F-4565-9164-39C4925E467B}'";
    return execFileSync(powershell,["-NoProfile","-NonInteractive","-Command",script],opts).trimEnd();
  }
  const config=process.env.XDG_CONFIG_HOME || path.join(homedir(),".config");
  const xdg=readFileSync(path.join(config,"user-dirs.dirs"),"utf8");
  return xdg.match(/^XDG_DOWNLOAD_DIR="([^"\r\n]+)"/m)?.[1].replace(/^\$HOME(?=\/|$)/,()=>homedir());
}

// Discovery is read-only. Creation belongs to the first actual save.
export function downloads(lookup=systemDownloads) {
  let root;
  try { root=lookup(); } catch {}
  try {
    const dir=inspectPath(localPath(root || path.join(homedir(),"Downloads")),true);
    if (dir.path===homedir()) fail("OUTPUT_LOCATION_UNAVAILABLE");
    const target=path.join(dir.path,"ChiPlot");
    accessSync(existsSync(target) ? inspectPath(target,true).path : dir.path,constants.W_OK);
    return { ...dir, target };
  } catch { fail("OUTPUT_LOCATION_UNAVAILABLE"); }
}

// Tests substitute an isolated system folder before loading the stdio entry.
export const locations = {downloads};
