import {windows} from './windows.mjs'

// All dialog text is inert data on stdin, never a command or an HTML page.
// The local question name is deliberately absent from the model's request.
export function confirm({action,text,thread,folder}){
  const reading=action==='read'
  const heading={create:'新建问题并保存原话',append:'回读所选问题并追加本次尝试',read:'只读接续一个问题'}[action]
  const detail=reading?'只将所选问题、近期尝试和对应回复交给本轮 Codex 模型，不保存新内容。':
    (action==='create'?'仅写入以下原话和问法，不回读历史。':'将所选问题和近期尝试交给本轮 Codex 模型，并保存以下原话及尝试。')
  return windows(String.raw`
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$form=[Windows.Forms.Form]::new()
$form.Text='问学 · 本次授权'
$form.ClientSize=[Drawing.Size]::new(592,516)
$form.StartPosition='CenterScreen'
$form.FormBorderStyle='FixedDialog'
$form.MaximizeBox=$false
$form.MinimizeBox=$false
$form.TopMost=$true
$form.Font=[Drawing.Font]::new('Microsoft YaHei UI',10)
function New-Control($type,$x,$y,$w,$h,$label){
  $control=New-Object ('Windows.Forms.'+$type)
  $control.SetBounds($x,$y,$w,$h)
  $control.Text=$label
  $form.Controls.Add($control)
  return $control
}
$title=New-Control Label 22 16 550 34 $data.heading
$title.Font=[Drawing.Font]::new('Microsoft YaHei UI',14,[Drawing.FontStyle]::Bold)
$null=New-Control Label 24 56 544 52 $data.detail
$preview=New-Control TextBox 24 108 544 115 ''
$preview.Multiline=$true
$preview.ScrollBars='Vertical'
$preview.ReadOnly=$true
$preview.Text=$data.text
$null=New-Control Label 24 238 544 26 '本机题名（新建时自定，接续时输入相同名称，不交给模型）'
$name=New-Control TextBox 24 266 544 30 ''
$answer=New-Control CheckBox 24 306 544 32 '另存本轮助手最终回复（15 分钟内一次，按助手署名）'
$answer.Visible=!$data.reading
$null=New-Control Label 24 345 544 70 ('本机独立库 · 明文 SQLite · 线程尾号 '+$data.thread+[Environment]::NewLine+$data.folder)
$null=New-Control Label 24 414 544 27 '仅限本次。未确认或超时将跳过。请勿在不可信环境中使用。'
$cancel=New-Control Button 286 458 120 38 '取消'
$cancel.DialogResult='Cancel'
$form.CancelButton=$cancel
$ok=New-Control Button 422 458 146 38 '允许本次操作'
$ok.Enabled=$false
$name.Add_TextChanged({$ok.Enabled=($name.Text -cmatch '\A[\p{L}0-9_-]{1,32}\z')})
$ok.Add_Click({if($ok.Enabled){$form.DialogResult='OK';$form.Close()}})
$timer=[Windows.Forms.Timer]::new()
$timer.Interval=60000
$timer.Add_Tick({$form.Close()})
$form.Add_Shown({$form.Activate();$null=$name.Focus();$timer.Start()})
try{
  if($form.ShowDialog() -eq 'OK'){
    @{name=$name.Text;answer=($answer.Checked -and !$data.reading)}|ConvertTo-Json -Compress
  }else{'null'}
}finally{$timer.Dispose();$form.Dispose()}
`,{heading,detail,thread,folder,reading,text:reading?'不会授权更改记录、画像或判断。':text},68000)
}
