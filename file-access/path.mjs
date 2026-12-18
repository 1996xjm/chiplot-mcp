import path from "node:path";
import { fileURLToPath } from "node:url";
import { lstatSync, realpathSync, statfsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fail, FileError } from "./errors.mjs";

export const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i;
export const powershell = path.join(process.env.SystemRoot || "C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
const unsafe = /[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u;

// Inspect path segments before either the URL parser or path.normalize can fold "..".
export function localPath(value, platform = process.platform) {
  const win = platform === "win32";
  const api = win ? path.win32 : path.posix;
  const bad = () => fail("FILE_PATH_INVALID");
  if (typeof value !== "string" || !value || unsafe.test(value)) bad();
  if (/^file:/i.test(value)) {
    if (!/^file:\/\/(?:localhost)?\/(?!\/)/i.test(value) || /[?#\\]|%2f|%5c/i.test(value)) bad();
    try {
      if (decodeURIComponent(value).split("/").some(s => s === ".." || s === ".")) bad();
      value = fileURLToPath(value, { windows:win });
    } catch { bad(); }
  }
  if (unsafe.test(value) || !api.isAbsolute(value) || /^[\\/]{2}/.test(value)) bad();
  if (win ? !/^[A-Za-z]:[\\/]/.test(value) : /[\\:]/.test(value)) bad();
  for (const s of value.slice(api.parse(value).root.length).split(/[\\/]/)) {
    if (s===".." || s==="." || win && (reserved.test(s) || /[:*?"<>|]|[. ]$/.test(s))) bad();
  }
  value = api.resolve(value);
  if (platform === "darwin" && /^\/(tmp|var|etc)(\/|$)/.test(value)) {
    const alias = "/" + value.split("/")[1];
    if (realpathSync(alias) !== "/private"+alias) bad();
    value = "/private"+value;
  }
  if (platform==="linux" && /^\/(?:dev|proc|sys)(?:\/|$)/.test(value)) bad();
  return value;
}

function localVolume(file) {
  if (process.platform === "win32") {
    // Check non-symlink reparse points and mapped network drives too.
    const script = "$ErrorActionPreference='Stop';$p=$env:CHIPLOT_CHECK;" +
      "if(([IO.DriveInfo]::new([IO.Path]::GetPathRoot($p))).DriveType -eq 'Network'){exit 1};" +
      "while($p){if([IO.File]::GetAttributes($p) -band [IO.FileAttributes]::ReparsePoint){exit 1};$p=[IO.Path]::GetDirectoryName($p)}";
    execFileSync(powershell,["-NoProfile","-NonInteractive","-Command",script],
      {windowsHide:true,env:{...process.env,CHIPLOT_CHECK:file},timeout:5000,stdio:"ignore"});
  } else if (process.platform === "darwin") {
    const mounts = execFileSync("/sbin/mount",[],{encoding:"utf8",timeout:2500,stdio:["ignore","pipe","ignore"]})
      .split("\n").map(s=>s.match(/ on (\/.*) \(([^()]*)\)$/))
      .filter(m=>m && (m[1]==="/" || file===m[1] || file.startsWith(m[1]+"/")))
      .sort((a,b)=>b[1].length-a[1].length);
    if (!mounts[0]?.[2].split(", ").includes("local")) fail("FILE_ACCESS_DENIED");
  } else {
    if ([0x6969,0xff534d42,0xfe534d42,0x517b,0x5346414f,0x9fa0,0x62656572].includes(statfsSync(file).type >>> 0))
      fail("FILE_ACCESS_DENIED");
  }
}

export function inspectPath(file, directory=false) {
  try {
    let part=path.parse(file).root;
    for (const segment of file.slice(part.length).split(path.sep)) {
      part=path.join(part,segment);
      if (lstatSync(part).isSymbolicLink()) fail("FILE_PATH_INVALID");
    }
    const actual=realpathSync.native(file);
    if (path.relative(file,actual) !== "") fail("FILE_PATH_INVALID");
    const st=lstatSync(actual,{bigint:true});
    if (!(directory ? st.isDirectory() : st.isFile())) fail("FILE_PATH_INVALID");
    localVolume(actual);
    return {path:actual,identity:identity(st),stamp:stamp(st),size:Number(st.size)};
  } catch (error) {
    if (directory) fail("OUTPUT_DIRECTORY_INVALID");
    if (error instanceof FileError) throw error;
    fail(error.code==="ENOENT" ? "FILE_NOT_FOUND" : "FILE_ACCESS_DENIED");
  }
}
export const identity = st => [st.dev,st.ino,st.birthtimeNs].join(":");
export const stamp = st => [identity(st),st.size,st.mtimeNs,st.ctimeNs].join(":");
