import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {userInfo} from 'node:os'

// Use a fixed command, never interpolate a path, prompt or selection into code.
const system=join(process.env.SystemRoot??'C:\\Windows','System32')
export function windows(script,input={},timeout=12000){
  const command=String.raw`
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$data=ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
`+script
  const result=execFileSync(join(system,'WindowsPowerShell/v1.0/powershell.exe'),[
    '-NoLogo','-NoProfile','-NonInteractive','-STA','-Command',command],{
    input:JSON.stringify(input),timeout,windowsHide:true,encoding:'utf8',
    stdio:['pipe','pipe','pipe'],cwd:system,env:{SystemRoot:process.env.SystemRoot,
      PATH:system,TEMP:process.env.TEMP,TMP:process.env.TMP,USERPROFILE:userInfo().homedir,
      PSModulePath:join(system,'WindowsPowerShell/v1.0/Modules')}
  })
  return JSON.parse(result)
}
export function attest(script){
  let host
  try{host=windows(String.raw`
$me=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$child=Get-CimInstance Win32_Process -Filter "ProcessId=$PID"
$chain=@()
foreach($expected in @('node.exe','pwsh.exe','codex.exe')){
  $parent=Get-CimInstance Win32_Process -Filter "ProcessId=$($child.ParentProcessId)"
  if(!$parent -or $parent.Name -ne $expected -or $parent.CreationDate -gt $child.CreationDate -or
     $parent.SessionId -ne $child.SessionId -or (Invoke-CimMethod $parent -MethodName GetOwnerSid).Sid -ne $me){throw 'identity'}
  $sig=Get-AuthenticodeSignature -LiteralPath $parent.ExecutablePath
  if($sig.Status -ne 'Valid'){throw 'signature'}
  $chain+=[pscustomobject]@{pid=$parent.ProcessId;started=$parent.CreationDate.Ticks.ToString()
    name=$parent.Name;path=$parent.ExecutablePath;publisher=$sig.SignerCertificate.GetNameInfo('SimpleName',$false)
    cmd=$(if($expected -ne 'codex.exe'){$parent.CommandLine})}
  $child=$parent
}
$pkg=Get-AppxPackage OpenAI.Codex
if($pkg.PackageFamilyName -ne 'OpenAI.Codex_2p2nqsd0c76g0' -or $pkg.Status -ne 'Ok' -or $pkg.SignatureKind -ne 'Store' -or
   (Join-Path $pkg.InstallLocation 'app\resources\codex.exe') -ne $child.ExecutablePath){throw 'package'}
@{sid=$me;chain=$chain;desktop=$child.SessionId;local=[Environment]::GetFolderPath('LocalApplicationData')}|ConvertTo-Json -Depth 4 -Compress
`)
  }catch(error){
    const reason=['identity','signature','package'].find(k=>String(error.stderr??'').startsWith(k))
    throw Error(({identity:'HOST_CHAIN',signature:'SIGNATURE',package:'PACKAGE'})[reason]??'WINDOWS')
  }
  return checkHost(host,script)
}
export function checkHost(host,script){
  const [node,shell,codex]=host.chain
  const hook=script.replace(/\\hooks\\turn\.mjs$/,'/hooks/turn.mjs')
  const cmd='"'+shell.path+'" -NoProfile -Command "node \\"'+hook+'\\"\nif ($?) { exit 0 }\nif ($LASTEXITCODE) { exit $LASTEXITCODE }\nexit 1"'
  if(node.pid!==process.pid||shell.pid!==process.ppid||node.path!==process.execPath||
      node.publisher!=='OpenJS Foundation'||shell.publisher!=='Microsoft Corporation'||
      codex.publisher!=='OpenAI OpCo, LLC'||!host.desktop||!host.sid||!host.local||
      !['"'+node.path+'" '+hook,'"'+node.path+'" "'+hook+'"'].includes(node.cmd)||
      shell.cmd.replaceAll('\r','')!==cmd)throw Error('HOOK_COMMAND')
  return {sid:host.sid,desktop:host.desktop,pid:codex.pid,started:codex.started,local:host.local}
}
export function directory(path,create){
  return windows(String.raw`
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
if($data.create -and ![IO.Directory]::Exists($data.path)){
  $acl=[Security.AccessControl.DirectorySecurity]::new()
  $acl.SetOwner($sid)
  $acl.SetAccessRuleProtection($true,$false)
  $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
  $null=[IO.Directory]::CreateDirectory($data.path,$acl)
}
$info=[IO.DirectoryInfo]::new($data.path)
if(!$info.Exists -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'directory'}
$acl=$info.GetAccessControl()
if(!$acl.AreAccessRulesProtected -or $acl.GetOwner([Security.Principal.SecurityIdentifier]) -ne $sid){throw 'owner'}
$rules=$acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
if($rules.Count -ne 1 -or $rules[0].IdentityReference -ne $sid -or $rules[0].AccessControlType -ne 'Allow' -or
   ($rules[0].InheritanceFlags -band 3) -ne 3 -or $rules[0].PropagationFlags -ne 'None'){throw 'acl'}
'true'
`,{path,create})
}

export function protect(value,open=false){
  const input=open?value:Buffer.from(JSON.stringify(value)).toString('base64')
  const result=windows(String.raw`
Add-Type -AssemblyName System.Security
$bytes=[Convert]::FromBase64String($data.input)
$purpose=[Text.Encoding]::UTF8.GetBytes('inquiry.codex.reply.v1')
if($data.open){$out=[Security.Cryptography.ProtectedData]::Unprotect($bytes,$purpose,'CurrentUser')}
else{$out=[Security.Cryptography.ProtectedData]::Protect($bytes,$purpose,'CurrentUser')}
ConvertTo-Json -InputObject ([Convert]::ToBase64String($out))
`,{input,open})
  return open?JSON.parse(Buffer.from(result,'base64')):result
}
