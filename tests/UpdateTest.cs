using System;
using System.IO;
using System.Web.Script.Serialization;
class UpdateTest {
    static void Check(bool ok) { if(!ok) throw new Exception("Update assertion failed"); }
    static void Main() {
        var data = new JavaScriptSerializer().Deserialize<Updates.Release[]>(
            "[{\"tag_name\":\"v1.1.0-beta.2\",\"prerelease\":true},{\"tag_name\":\"v9.0.0\",\"draft\":true},{\"tag_name\":\"v1.0.10\"},{\"tag_name\":\"v1.0.2\"}]");
        Check(Updates.Choose(data,"v1.0.1",false).tag_name=="v1.0.10");
        Check(Updates.Choose(data,"v1.0.1",true).tag_name=="v1.1.0-beta.2");
        Check(Updates.Choose(data,"v1.1.0",true)==null);
        Check(Updates.Rank("v1.2.3/../../")==-1);
        Check(Updates.Rank("v1.2.3-rc.3")<Updates.Rank("v1.2.3"));
        var hash=Updates.Hash(new MemoryStream(new byte[0]));
        Check(hash=="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
        var asset=new Updates.Asset { name="CADAVER-Setup.exe", digest="sha256:"+hash, size=1 };
        data[0].assets=new[]{asset};
        Check(Updates.Digest(data[0])==hash);
        asset.digest="bad";
        try {Updates.Digest(data[0]); throw new Exception("Invalid digest accepted");} catch(InvalidDataException){}
        Console.WriteLine("Update tests passed");
    }
}
