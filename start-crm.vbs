' Starts the Gravity Contractors CRM in the background (no window). Output goes to data\server.log.
' A shortcut to this file sits in your Windows Startup folder so the CRM starts when you log in.
' To stop auto-start: press Win+R, type  shell:startup , and delete the "Gravity CRM" shortcut.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
If Not fso.FolderExists(dir & "\data") Then fso.CreateFolder(dir & "\data")
sh.Run "cmd /c node --no-warnings server.js >> ""data\server.log"" 2>&1", 0, False
