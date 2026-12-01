Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
If Right(scriptDir, 1) = "\" Then scriptDir = Left(scriptDir, Len(scriptDir) - 1)
electronExe = fso.BuildPath(scriptDir, "node_modules\electron\dist\electron.exe")

If Not fso.FileExists(electronExe) Then
    WshShell.Run """" & fso.BuildPath(scriptDir, "KasaOS-Baslat.bat") & """", 1, False
Else
    WshShell.Run """" & electronExe & """ """ & scriptDir & """", 0, False
End If
