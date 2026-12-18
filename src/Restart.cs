using System;
using System.IO;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Windows.Forms;

class Restart {
    static void Wait(string id) {
        try {
            using(var p=Process.GetProcessById(int.Parse(id)))
                if(!p.WaitForExit(30000)) throw new Exception("Close CADAVER and try again.");
        } catch(ArgumentException) {}
    }
    static int Main(string[] args) {
        if(args.Length!=4 || !Regex.IsMatch(args[3],"^[0-9a-f]{32}$")) return 2;
        try {
            Wait(args[1]); Wait(args[0]);
            string dir=AppDomain.CurrentDomain.BaseDirectory, path=Path.Combine(dir,"CADAVER-Setup.exe");
            using(var input=File.OpenRead(path))
            using(var sha=SHA256.Create()) {
                string actual=BitConverter.ToString(sha.ComputeHash(input)).Replace("-","").ToLowerInvariant();
                if(actual!=args[2]) throw new Exception("Installer verification failed.");
                using(var p=Process.Start(new ProcessStartInfo(path,"/S"){UseShellExecute=false})) {
                    p.WaitForExit();
                    if(p.ExitCode!=0) throw new Exception("Installation failed.");
                }
            }
            var exe=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","CADAVER","cadaver.exe");
            Process.Start(new ProcessStartInfo(exe,"--resume "+args[3]){UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(exe)});
            try {File.Delete(path);} catch {}
            return 0;
        } catch(Exception e) { MessageBox.Show(e.Message,"CADAVER update failed"); return 1; }
    }
}
