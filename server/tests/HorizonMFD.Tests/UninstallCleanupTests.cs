using HorizonMFD.Core.Setup;

namespace HorizonMFD.Tests;

public class UninstallCleanupTests
{
    private const string Ours = "-- added by HorizonMFD\r\ngrpc.client.server.port = 2942\r\n";

    private static (UninstallCleanup Cleanup, FakeSetupEnvironment Env, string AppData, string Install) Setup(string? userCfg = null)
    {
        var env = new FakeSetupEnvironment();
        var appData = TempDir.Create();
        var install = TempDir.Create();
        if (userCfg is not null) File.WriteAllText(Path.Combine(install, "user.cfg"), userCfg);
        return (new UninstallCleanup(env, appData, @"C:\Apps\HorizonMFD.exe", 29100, [install]), env, appData, install);
    }

    [Fact]
    public void Finds_nothing_to_remove_on_a_clean_pc()
    {
        var (cleanup, _, appData, _) = Setup();
        Directory.Delete(appData);
        Assert.Equal(new UninstallFindings(false, false, false, 0), cleanup.Detect());
    }

    [Fact]
    public void Finds_the_rule_the_setup_changes_and_the_layouts()
    {
        var (cleanup, env, appData, _) = Setup("r.graphicsRenderer = 2\r\n" + Ours);
        env.Firewall = new FirewallState(true, [new FirewallRule(Firewall.RuleName, true, true, FirewallProfiles.Private)]);
        Directory.CreateDirectory(Path.Combine(appData, "layouts"));
        File.WriteAllText(Path.Combine(appData, "layouts", "a.json"), "{}");
        File.WriteAllText(Path.Combine(appData, "layouts", "b.json"), "{}");

        Assert.Equal(new UninstallFindings(true, true, true, 2), cleanup.Detect());
    }

    [Fact]
    public void The_variable_alone_counts_as_a_setup_change()
    {
        var (cleanup, env, _, _) = Setup("r.graphicsRenderer = 2\r\n");
        Assert.False(cleanup.Detect().GameSetup);
        env.Vars[SetupChecker.EnvVar] = "true";
        Assert.True(cleanup.Detect().GameSetup);
    }

    [Fact]
    public void A_rule_that_isnt_the_apps_doesnt_count()
    {
        var (cleanup, env, _, _) = Setup();
        env.Firewall = new FirewallState(true, [new FirewallRule("Someone else's port rule", true, true, FirewallProfiles.Private)]);
        Assert.False(cleanup.Detect().FirewallRule);
    }

    [Fact]
    public void Removes_only_what_was_chosen()
    {
        var (cleanup, env, appData, install) = Setup("r.graphicsRenderer = 2\r\n" + Ours);
        env.Vars[SetupChecker.EnvVar] = "true";

        cleanup.Remove(firewall: false, gameSetup: true, appData: false);
        Assert.False(env.Vars.ContainsKey(SetupChecker.EnvVar));
        Assert.Equal("r.graphicsRenderer = 2\r\n", File.ReadAllText(Path.Combine(install, "user.cfg")));
        Assert.True(Directory.Exists(appData));

        cleanup.Remove(firewall: false, gameSetup: false, appData: true);
        Assert.False(Directory.Exists(appData));
    }

    [Fact]
    public void The_remove_command_deletes_the_rules_by_name_and_exe_only()
    {
        var command = Firewall.RemoveCommand(@"C:\Apps\HorizonMFD.exe");
        Assert.Contains("delete rule name=\"HorizonMFD\"", command);
        Assert.Contains("delete rule name=all program=\"C:\\Apps\\HorizonMFD.exe\"", command);
        Assert.DoesNotContain("add rule", command);
        // Runs with admin rights: by full path, and without the user's AutoRun commands.
        Assert.StartsWith("/d /c ", command);
        Assert.DoesNotContain(" netsh ", command);
        Assert.True(Path.IsPathFullyQualified(Firewall.Cmd));
        Assert.StartsWith(command, Firewall.FixCommand(@"C:\Apps\HorizonMFD.exe", 29100));
    }
}
