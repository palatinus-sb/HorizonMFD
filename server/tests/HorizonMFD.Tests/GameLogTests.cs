using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using HorizonMFD.Core.Game;
using HorizonMFD.Core.GameLog;
using HorizonMFD.Core.Store;
using Sc.Game.Telemetry.V1;

namespace HorizonMFD.Tests;

/// <summary>Lines as the game writes them, with made-up names and ids.</summary>
internal sealed class LogText
{
    public const string Me = "100200300400";
    public const string NoId = "00000000-0000-0000-0000-000000000000";
    public static readonly DateTimeOffset Start = new(2026, 12, 1, 18, 0, 0, TimeSpan.Zero);

    private readonly StringBuilder _text = new();
    private DateTimeOffset _now = Start;

    public DateTimeOffset Now => _now;

    private string Stamp => $"<{_now:yyyy-MM-ddTHH:mm:ss.fff}Z>";

    public LogText Wait(double seconds)
    {
        _now = _now.AddSeconds(seconds);
        return this;
    }

    public LogText Raw(string line)
    {
        _text.Append(line).Append("\r\n");
        return this;
    }

    public LogText Line(string line) => Raw($"{Stamp} {line}");

    public LogText Login() => Line($"[Notice] <AccountLoginCharacterStatus_Character> Character: createdAt 1 - updatedAt 2 - geid {Me} - accountId 7 - name TestPilot - state STATE_CURRENT [Team_GameServices][Login]");

    public LogText Menu() => Wait(1).Line("Requesting game mode Frontend_Main/SC_Frontend")
        .Line("[Notice] <Channel Connection Complete> map=\"megamap\" remoteAddr=<local>:16 localAddr=<local>:12300 [Team_Network]");

    public LogText Join() => Wait(1).Line("[Notice] <Channel Connection Complete> map=\"megamap\" remoteAddr=192.0.2.10:64300 localAddr=0.0.0.0:64090 [Team_Network]");

    public LogText Attach(string port, string itemClass, int id, string status = "persistent") =>
        Line($"[Notice] <AttachmentReceived> Player[TestPilot] Attachment[{itemClass}_{id}, {itemClass}, {id}] Status[{status}] Port[{port}] Elapsed[21.1] [Team_CoreGameplayFeatures][Inventory]");

    public LogText Body(int id = 1) => Wait(1).Attach("Body_ItemPort", "body_01_noMagicPocket", id);

    public LogText Notify(string text, string mission = NoId, string objective = "") =>
        Line($"[Notice] <SHUDEvent_OnNotification> Added notification \"{text}\" [3] to queue. New queue size: 1, MissionId: [{mission}], ObjectiveId: [{objective}] [Team_CoreGameplayFeatures][Missions][Comms]");

    public LogText Accept(string mission, string title) => Notify($"Contract Accepted:  {title}: ", mission);

    public LogText Upsert(string mission, string objective, string state) =>
        Line($"[Notice] <ObjectiveUpserted> Received ObjectiveUpserted push message for: mission_id {mission} - objective_id {objective} - state MISSION_OBJECTIVE_STATE_{state} - created 0 - flags=ShowInLog| [Team_GameServices][Missions]");

    public LogText End(string mission, string type = "Complete") =>
        Line($"[Notice] <EndMission> Ending mission for player. MissionId[{mission}] Player[TestPilot] PlayerId[{Me}] CompletionType[{type}] Reason[Mission Ended] [Team_MissionFeatures][Missions]");

    public LogText Destroyed(string vehicleClass, int id, string owner = "0", string driver = "0", string killer = "0", string killerName = "SomeoneElse") =>
        Line($"[Notice] <Vehicle Destroyed> Vehicle '{vehicleClass}_{id}' [{id}] class '{vehicleClass}' (owner player [{owner}], driver [{driver}]) destroyed: reason [Combat] level [0] -> [2] flags [4066] killer '{killerName}' [{killer}] authority [0] [Team_CGP4][Vehicle]");

    public LogText QuantumTarget(string vehicleClass, int id) =>
        Line($"[Notice] <Player Selected Quantum Target - Local> [ItemNavigation][CL][123] | NOT AUTH | {vehicleClass}_{id}[{id}]|CSCItemNavigation::OnPlayerSelectedQuantumTarget|Player has selected point Somewhere_LOC as their destination, routing locally [Team_CGP4][QuantumTravel]");

    public LogText QuantumArrived(string vehicleClass, int id) =>
        Line($"[Notice] <Quantum Drive Arrived - Arrived at Final Destination> [ItemNavigation][CL][123] | NOT AUTH | {vehicleClass}_{id}[{id}]|CSCItemNavigation::OnQuantumDriveArrived|Quantum Drive has arrived at final destination [Team_CGP4][QuantumTravel]");

    public byte[] Bytes => Encoding.UTF8.GetBytes(_text.ToString());

    public IReadOnlyList<LogLine> Lines => new LogLineReader().Read(Bytes);

    public override string ToString() => _text.ToString();
}

public class LogLineReaderTests
{
    [Fact]
    public void Reads_only_the_lines_it_knows()
    {
        var lines = new LogText().Login()
            .Line("[Notice] <SomethingElse> whatever")
            .Raw("no timestamp <StoreItem>")
            .Line("Requesting game mode Frontend_Main/SC_Frontend")
            .Lines;
        Assert.Equal([LogTags.Character, LogTags.GameMode], lines.Select(l => l.Tag));
        Assert.Equal(LogText.Start, lines[0].At);
        Assert.Equal("Frontend_Main/SC_Frontend", lines[1].Body);
    }

    [Fact]
    public void Joins_a_notification_that_runs_over_several_lines()
    {
        var line = Assert.Single(new LogText().Notify("Objective Complete: Go to the Outpost\r\n<2026-12-01T18:00:00.000Z> : ", "m-1", "o-1").Lines);
        Assert.Equal(new LogNotification("Objective Complete: Go to the Outpost", "m-1", "o-1"), line.Notification);
    }

    [Fact]
    public void Gives_up_on_a_notification_without_an_end()
    {
        var text = new LogText().Line("[Notice] <SHUDEvent_OnNotification> Added notification \"Cut off").Notify("Second: ");
        Assert.Equal("Second", Assert.Single(text.Lines).Notification!.Text);

        text = new LogText().Line("[Notice] <SHUDEvent_OnNotification> Added notification \"Cut off");
        for (var i = 0; i < 20; i++) text.Line("more text");
        Assert.Equal("Second", Assert.Single(text.Notify("Second: ").Lines).Notification!.Text);
    }

    [Fact]
    public void A_line_may_be_cut_anywhere_between_two_reads()
    {
        var bytes = new LogText().Accept("m-1", "Fetch the Café <EM4>[50 Rep]</EM4>").Notify("New Objective: Go\r\n<2026-12-01T18:00:00.000Z> : ", "m-1", "o-1").Bytes;
        for (var cut = 0; cut <= bytes.Length; cut++)
        {
            var reader = new LogLineReader();
            LogLine[] lines = [.. reader.Read(bytes[..cut]), .. reader.Read(bytes[cut..])];
            Assert.Equal(["Contract Accepted: Fetch the Café [50 Rep]", "New Objective: Go"], lines.Select(l => l.Notification!.Text));
        }
    }

    [Theory]
    [InlineData("Go to ~mission(Location|Address): ", "Go to …")]
    [InlineData("A <EM4>[BP]</EM4>  b : ", "A [BP] b")]
    public void Cleans_texts(string text, string expected) => Assert.Equal(expected, LogNotification.Clean(text));
}

public class ItemNamesTests
{
    private static readonly ItemNames Names = ItemNames.Parse(new StringReader("""
        item_Namegun_rifle_01=Test Rifle
        item_Namegun_rifle_01_tint02,P=Test Rifle "Red"
        item_Name_abc_core_01=Alpha Core
        item_Descabc_core_01=Item Type: Heavy Armor\nDamage Reduction: 40%
        item_Descabc_core_02=Item Type: Super Heavy Armor\nx
        item_Descabc_suit_medium_01=Item Type: Undersuit\nx
        item_Namebad=@item_Namebad
        vehicle_NameABCD_Arrow=Test Arrow
        vehicle_NameABCD_Arrow_Stealth,P=Test Arrow Stealth
        """));

    [Theory]
    [InlineData("GUN_rifle_01", "Test Rifle")]
    [InlineData("gun_rifle_01_tint02", "Test Rifle \"Red\"")]
    [InlineData("gun_rifle_01_tint07", "Test Rifle")]
    [InlineData("abc_core_01", "Alpha Core")]
    [InlineData("cds_armor_medium_helmet_01_01_01", "CDS Armor Medium Helmet")]
    [InlineData("klwe_pistol_energy_01_mag", "KLWE Pistol Energy Mag")]
    [InlineData("Mining_Gadget_SHIN_Sabir", "Mining Gadget SHIN Sabir")]
    [InlineData("bad", "Bad")]
    [InlineData("01", "01")]
    public void Names_items(string itemClass, string expected) => Assert.Equal(expected, Names.Item(itemClass));

    [Theory]
    [InlineData("ABCD_Arrow_PU_AI_CRIM", "Test Arrow")]
    [InlineData("ABCD_Arrow_Stealth", "Test Arrow Stealth")]
    [InlineData("WXYZ_Hawk_PU_AI_CRIM", "WXYZ Hawk")]
    public void Names_vehicles(string vehicleClass, string expected) => Assert.Equal(expected, Names.Vehicle(vehicleClass));

    [Theory]
    [InlineData("abc_core_01", ArmorWeight.Heavy)]
    [InlineData("abc_core_02", ArmorWeight.Heavy)]
    [InlineData("cds_combat_superheavy_arms_02", ArmorWeight.Heavy)]
    [InlineData("rrs_combat_light_backpack_01", ArmorWeight.Light)]
    [InlineData("ccc_medium_armor_core_01", ArmorWeight.Medium)]
    [InlineData("rsi_odyssey_undersuit_01", ArmorWeight.Unspecified)]
    public void Weighs_armor(string itemClass, ArmorWeight expected) => Assert.Equal(expected, Names.Weight(itemClass));

    [Fact]
    public void Reads_the_language_the_game_is_set_to()
    {
        var dir = TempDir.Create();
        Assert.Equal("GUN Rifle", ItemNames.Load(dir).Item("gun_rifle_01"));

        foreach (var (language, name) in new[] { ("english", "Test Rifle"), ("german", "Testgewehr") })
        {
            var folder = Directory.CreateDirectory(Path.Combine(dir, "Data", "Localization", language)).FullName;
            File.WriteAllText(Path.Combine(folder, "global.ini"), $"item_Namegun_rifle_01={name}\r\n", new UTF8Encoding(encoderShouldEmitUTF8Identifier: true));
        }
        Assert.Equal("Test Rifle", ItemNames.Load(dir).Item("gun_rifle_01"));
        File.WriteAllText(Path.Combine(dir, "user.cfg"), "g_language = german\r\n");
        Assert.Equal("Testgewehr", ItemNames.Load(dir).Item("gun_rifle_01"));
    }
}

public class LoadoutTrackerTests
{
    private const string Rifle = "abc_rifle_01", Magazine = "abc_rifle_01_mag", Pistol = "abc_pistol_01";

    private static LogLoadout Loadout(LogText text)
    {
        var tracker = new LoadoutTracker();
        foreach (var line in text.Lines) tracker.Read(line);
        return tracker.Current(ItemNames.None);
    }

    private static LogText Spawn() => new LogText().Menu().Join().Body()
        .Attach("Armor_Undersuit", "abc_undersuit_01", 10)
        .Attach("Armor_Helmet", "abc_heavy_helmet_01", 11)
        .Attach("Armor_Torso", "abc_heavy_core_01", 12)
        .Attach("Head_ItemPort", "head_01", 13)
        .Attach("backpack", "abc_light_backpack_01", 14)
        .Attach("magazine_attach_1", Magazine, 30)
        .Attach("wep_sidearm", Pistol, 20)
        .Attach("magazine_attach", "abc_pistol_01_mag", 21)
        .Attach("wep_stocked_3", Rifle, 22)
        .Attach("magazine_attach", Magazine, 23)
        .Attach("optics_attach", "abc_optics_01", 24)
        .Attach("magazine_attach_2", Magazine, 31)
        .Attach("medPen_attach_1", "abc_pen_01", 32)
        .Attach("utility_attach_1", "abc_tool_01", 25)
        .Attach("module_attach", "abc_tool_module_01", 26)
        .Attach("mobiglas_attach", "mobiglas", 27);

    private static string[] Parts(LogWeapon weapon) => weapon.Parts.Select(p => p.Class).ToArray();

    [Fact]
    public void Lists_the_gear_logged_on_spawning()
    {
        var loadout = Loadout(Spawn());
        Assert.Equal("ABC Heavy Helmet", loadout.Helmet.Name);
        Assert.False(loadout.Helmet.Stowed);
        Assert.Equal(ArmorWeight.Heavy, loadout.Torso.Weight);
        Assert.Equal(ArmorWeight.Light, loadout.Backpack.Weight);
        Assert.Equal(ArmorWeight.Unspecified, loadout.Undersuit.Weight);
        Assert.Null(loadout.Arms);
        Assert.Null(loadout.InHand);
        Assert.Equal([Rifle, Pistol], loadout.Weapons.Select(w => w.Class));
        Assert.Equal([Magazine, "abc_optics_01"], Parts(loadout.Weapons[0]));
        Assert.Equal(["abc_pistol_01_mag"], Parts(loadout.Weapons[1]));
        Assert.Equal(["abc_tool_module_01"], Parts(Assert.Single(loadout.Utilities)));
        Assert.Equal([(Magazine, 2), ("abc_pen_01", 1)], loadout.Supplies.Select(s => (s.Class, s.Count)));
    }

    [Fact]
    public void A_drawn_weapon_keeps_its_place()
    {
        var text = Spawn().Wait(5).Attach("weapon_attach_hand_right", Rifle, 22).Attach("magazine_attach", Magazine, 23).Attach("optics_attach", "abc_optics_01", 24);
        var loadout = Loadout(text);
        Assert.Equal(Rifle, loadout.InHand.Class);
        Assert.Equal([true, false], loadout.Weapons.Select(w => w.InHand));
        Assert.Equal(2, loadout.Weapons[0].Parts.Count);

        loadout = Loadout(text.Wait(5).Attach("wep_stocked_3", Rifle, 22).Attach("magazine_attach", Magazine, 23).Attach("optics_attach", "abc_optics_01", 24));
        Assert.Null(loadout.InHand);
        Assert.All(loadout.Weapons, w => Assert.False(w.InHand));
        Assert.Equal(2, loadout.Weapons[0].Parts.Count);
    }

    [Fact]
    public void A_new_magazine_swaps_places_with_the_loaded_one()
    {
        var loadout = Loadout(Spawn()
            .Wait(5).Attach("weapon_attach_hand_right", Rifle, 22).Attach("magazine_attach", Magazine, 23)
            .Wait(5).Attach("magazine_attach", Magazine, 31).Attach("magazine_attach_2", Magazine, 23));
        Assert.Equal([Magazine, "abc_optics_01"], Parts(loadout.Weapons[0]));
        Assert.Equal(2, loadout.Supplies.Single(s => s.Class == Magazine).Count);

        // An empty one is thrown away: only the new one is logged.
        loadout = Loadout(Spawn()
            .Wait(5).Attach("weapon_attach_hand_right", Rifle, 22).Attach("magazine_attach", Magazine, 23)
            .Wait(5).Attach("magazine_attach", Magazine, 31));
        Assert.Equal(1, loadout.Supplies.Single(s => s.Class == Magazine).Count);
    }

    [Fact]
    public void The_helmet_can_hang_on_the_belt()
    {
        var text = Spawn().Wait(5).Attach("weapon_attach_hand_left", "abc_heavy_helmet_01", 11);
        Assert.True(Loadout(text).Helmet.Stowed);
        Assert.True(Loadout(text.Wait(1).Attach("helmethook_attach", "abc_heavy_helmet_01", 11)).Helmet.Stowed);
        Assert.False(Loadout(text.Wait(1).Attach("Armor_Helmet", "abc_heavy_helmet_01", 11)).Helmet.Stowed);
    }

    [Fact]
    public void Another_item_in_a_slot_replaces_the_old_one()
    {
        var loadout = Loadout(Spawn().Wait(5).Attach("Armor_Torso", "xyz_light_core_01", 40).Attach("wep_stocked_3", "xyz_shotgun_01", 41));
        Assert.Equal(ArmorWeight.Light, loadout.Torso.Weight);
        Assert.Equal(["xyz_shotgun_01", Pistol], loadout.Weapons.Select(w => w.Class));
        Assert.Empty(loadout.Weapons[0].Parts);
    }

    [Fact]
    public void Stored_and_dropped_items_are_gone()
    {
        var loadout = Loadout(Spawn().Wait(5)
            .Line("[Notice] <StoreItem> Request[131] store 'abc_pistol_01_20' [20] by 'TestPilot' [100200300400] To Inventory[INVALID] Class[abc_pistol_01] Rank[a] ItemsCount[9]"));
        Assert.Equal([Rifle], loadout.Weapons.Select(w => w.Class));

        // The rifle never went back to its slot before the pistol was drawn.
        loadout = Loadout(Spawn().Wait(5).Attach("weapon_attach_hand_right", Rifle, 22).Wait(5).Attach("weapon_attach_hand_right", Pistol, 20));
        Assert.Equal([Pistol], loadout.Weapons.Select(w => w.Class));
    }

    [Fact]
    public void A_new_body_starts_over()
    {
        var loadout = Loadout(Spawn().Body(2).Attach("Armor_Undersuit", "abc_gown_01", 50));
        Assert.Equal("abc_gown_01", loadout.Undersuit.Class);
        Assert.Null(loadout.Helmet);
        Assert.Empty(loadout.Weapons);
        Assert.Empty(loadout.Supplies);
    }

    [Fact]
    public void The_menu_character_and_previews_do_not_count()
    {
        Assert.Equal(new LogLoadout(), Loadout(Spawn().Menu().Body(3).Attach("Armor_Undersuit", "abc_undersuit_01", 60)));
        Assert.Null(Loadout(Spawn().Attach("Armor_Legs", "abc_legs_01", 61, status: "local")).Legs);
    }
}

public class ContractTrackerTests
{
    private static LogContracts Contracts(LogText text)
    {
        var tracker = new ContractTracker();
        foreach (var line in text.Lines) tracker.Read(line);
        return tracker.Current();
    }

    private static string[] Titles(LogText text) => Contracts(text).Contracts.Select(c => c.Title).ToArray();

    [Fact]
    public void Lists_accepted_contracts_newest_first()
    {
        var text = new LogText().Accept("m-1", "First <EM4>[50 Rep]</EM4>").Accept("m-2", "Second: With a Colon")
            .Notify("Contract Shared: Third: ")
            .Notify("Hangar Request Completed: ");
        Assert.Equal(["Second: With a Colon", "First [50 Rep]"], Titles(text));
    }

    [Fact]
    public void Knows_the_id_the_telemetry_has_for_it()
    {
        var text = new LogText()
            .Line("[Notice] <CLocalMissionPhaseMarker::CreateMarker> Creating objective marker: missionId [m-1], generator name [Someone_Hauling], contract [Haul_Intro], contractDefinitionId[def-1], objectiveId [o-1], markerEntityId [1015]")
            .Accept("m-1", "First").Accept("m-2", "Second");
        Assert.Equal([("m-2", ""), ("m-1", "def-1")], Contracts(text).Contracts.Select(c => (c.Id, c.DefinitionId)));
    }

    [Fact]
    public void Follows_the_objectives()
    {
        var text = new LogText().Accept("m-1", "First")
            .Upsert("m-1", "phase", "INPROGRESS") // hidden: it never gets a text
            .Notify("New Objective: Go there: ", "m-1", "o-1").Upsert("m-1", "o-1", "INPROGRESS")
            .Upsert("m-1", "o-2", "INPROGRESS").Notify("New Objective: Fetch it: ", "m-1", "o-2")
            .Notify("New Objective: Never mind: ", "m-1", "o-3")
            .Notify("New Objective: Be quick: ", "m-1", "o-4")
            .Notify("Objective Complete: Go there: ", "m-1", "o-1")
            .Upsert("m-1", "o-4", "FAILED")
            .Notify("Objective Withdrawn: Never mind: ", "m-1", "o-3");
        var contract = Assert.Single(Contracts(text).Contracts);
        Assert.Equal(
            [("Go there", ObjectiveState.Completed), ("Fetch it", ObjectiveState.Open), ("Be quick", ObjectiveState.Failed)],
            contract.Objectives.Select(o => (o.Text, o.State)));
        Assert.Equal(1, contract.ObjectivesCompleted);
    }

    [Fact]
    public void Works_in_other_languages()
    {
        var text = new LogText().Notify("Auftrag angenommen: Erster: ", "m-1")
            .Notify("Neues Ziel: Geh hin: ", "m-1", "o-1").Notify("Ziel erreicht: Geh hin: ", "m-1", "o-1");
        var contract = Assert.Single(Contracts(text).Contracts);
        Assert.Equal("Erster", contract.Title);
        Assert.Equal(ObjectiveState.Completed, Assert.Single(contract.Objectives).State);
    }

    [Fact]
    public void An_ended_contract_is_gone_for_good()
    {
        var text = new LogText().Accept("m-1", "First").Accept("m-2", "Second").End("m-1").Notify("Contract Complete: First: ", "m-1")
            .Line("[Notice] <MissionEnded> Received MissionEnded push message for: mission_id m-2 - mission_state MISSION_STATE_FAILED [Team_GameServices][Missions]")
            .Notify("Second: ", "m-2");
        Assert.Empty(Titles(text));
    }

    [Fact]
    public void Contracts_come_back_when_joining_announces_them_again()
    {
        var text = new LogText().Accept("m-1", "First").Notify("New Objective: Go there: ", "m-1", "o-1").Accept("m-2", "Second").Menu();
        Assert.Empty(Titles(text));
        var contract = Assert.Single(Contracts(text.Join().Accept("m-1", "First")).Contracts);
        Assert.Equal("Go there", Assert.Single(contract.Objectives).Text);
    }
}

public class InjuryTrackerTests
{
    private readonly InjuryTracker _tracker = new();
    private readonly LogText _text = new();

    private void Read(LogText text)
    {
        foreach (var line in text.Lines) _tracker.Read(line);
    }

    private (BodyPart, InjurySeverity, int)[] Injuries => _tracker.Current().Injuries.Select(i => (i.BodyPart, i.Severity, i.Tier)).ToArray();

    [Fact]
    public void Lists_one_per_body_part_the_worst_first()
    {
        Read(_text.Notify("Minor Injury Detected - Left arm - Tier 3 Treatment Required : ")
            .Notify("Minor Injury Detected - Head - Tier 3 Treatment Required : ")
            .Notify("Severe Injury Detected - Right leg - Tier 1 Treatment Required : ")
            .Notify("Moderate Injury Detected - Left arm - Tier 2 Treatment Required : ")
            .Notify("Minor Injury Detected - Tail - Tier 3 Treatment Required : "));
        Assert.Equal(
            [(BodyPart.RightLeg, InjurySeverity.Severe, 1), (BodyPart.LeftArm, InjurySeverity.Moderate, 2), (BodyPart.Head, InjurySeverity.Minor, 3)],
            Injuries);
    }

    [Fact]
    public void Clears_them_once_the_maximum_health_is_full_again()
    {
        Read(_text.Wait(60).Notify("Minor Injury Detected - Torso - Tier 3 Treatment Required : "));
        _tracker.SetMaxHealth(100, _text.Now.AddSeconds(-1)); // from before it
        _tracker.SetMaxHealth(100, _text.Now.AddSeconds(4)); // may not show it yet
        _tracker.SetMaxHealth(90, _text.Now.AddSeconds(30));
        Assert.Single(Injuries);
        _tracker.SetMaxHealth(99.999, _text.Now.AddSeconds(60));
        Assert.Empty(Injuries);
    }

    [Fact]
    public void A_new_body_has_none()
    {
        Read(_text.Notify("Severe Injury Detected - Torso - Tier 1 Treatment Required : ").Body());
        Assert.Empty(Injuries);
    }
}

public class ActivityTrackerTests
{
    private static string[] Events(LogText text)
    {
        var tracker = new ActivityTracker();
        foreach (var line in text.Lines) tracker.Read(line, ItemNames.None);
        return tracker.Current().Events.Select(e => e.Tone == LogEventTone.Unspecified ? e.Text : $"{e.Text} ({e.Tone})").ToArray();
    }

    [Fact]
    public void Tells_what_happened_newest_first()
    {
        var text = new LogText().Login()
            .Accept("m-1", "First").Notify("New Objective: Go there: ", "m-1", "o-1").Notify("Objective Complete: Go there: ", "m-1", "o-1")
            .Notify("Moderate Injury Detected - Left arm - Tier 2 Treatment Required : ")
            .End("m-1").Line("[Notice] <MissionEnded> Received MissionEnded push message for: mission_id m-1 - mission_state MISSION_STATE_COMPLETED [x]")
            .Notify("Contract Complete: First: ", "m-1")
            .Notify("Received Blueprint: Test Rifle: ").Notify("Hangar Request Completed: ")
            .Notify("Leaving Armistice Zone - Caution Advised: ").Notify("Entered People's Alliance Jurisdiction: ")
            .Accept("m-2", "Second").End("m-2", "Abandon").Accept("m-3", "Third").End("m-3", "Fail");
        Assert.Equal(
            [
                "Contract failed: Third (Bad)", "Contract accepted: Third",
                "Contract abandoned: Second (Caution)", "Contract accepted: Second",
                "Entered People's Alliance jurisdiction", "Leaving armistice zone", "Hangar request completed", "Blueprint received: Test Rifle",
                "Contract complete: First", "Moderate injury: left arm, tier 2 (Caution)",
                "Objective complete: Go there", "New objective: Go there", "Contract accepted: First",
            ],
            Events(text));
    }

    [Fact]
    public void Keeps_other_players_out()
    {
        var text = new LogText().Login()
            .Notify("New Member Joined\r\n<2026-12-01T18:00:00.000Z> SomeoneElse: ").Notify("Quantum Travel Calibration Started By SomeoneElse: ")
            .Notify("Friend Added: SomeoneElse: ")
            .Destroyed("ABCD_Arrow", 1).Destroyed("ABCD_Arrow", 2, owner: "999", driver: "999", killer: "998");
        Assert.Empty(Events(text));
    }

    [Fact]
    public void Tells_the_ships_the_player_destroyed_or_lost_once()
    {
        var text = new LogText().Login()
            .Destroyed("WXYZ_Hawk_PU_AI_CRIM", 1, killer: LogText.Me, killerName: "TestPilot").Destroyed("WXYZ_Hawk_PU_AI_CRIM", 1, killer: LogText.Me, killerName: "TestPilot")
            .Destroyed("ABCD_Arrow", 2, owner: LogText.Me, killer: "999");
        Assert.Equal(["Lost: ABCD Arrow (Bad)", "Destroyed: WXYZ Hawk"], Events(text));
    }

    [Fact]
    public void Tells_when_a_ship_the_player_set_a_course_in_arrives()
    {
        var text = new LogText().Login()
            .QuantumArrived("WXYZ_Hawk", 1).QuantumTarget("ABCD_Arrow", 2).QuantumArrived("WXYZ_Hawk", 1).QuantumArrived("ABCD_Arrow", 2);
        Assert.Equal(["Quantum travel complete: ABCD Arrow"], Events(text));
    }

    [Fact]
    public void Joining_again_repeats_nothing()
    {
        var text = new LogText().Accept("m-1", "First").Notify("New Objective: Go there: ", "m-1", "o-1");
        Assert.Equal(Events(text), Events(text.Menu().Join().Accept("m-1", "First").Notify("New Objective: Go there: ", "m-1", "o-1")));
    }

    [Fact]
    public void Keeps_the_last_ones_only()
    {
        var text = new LogText();
        for (var i = 0; i < ActivityTracker.MaxEvents + 5; i++) text.Accept($"m-{i}", $"No. {i}");
        var events = Events(text);
        Assert.Equal(ActivityTracker.MaxEvents, events.Length);
        Assert.Equal($"Contract accepted: No. {ActivityTracker.MaxEvents + 4}", events[0]);
    }
}

public class GameLogFollowerTests
{
    private readonly FakeLocator _locator = new();
    private readonly GameMonitor _monitor;
    private readonly TelemetryStore _store = new(Frames.Protos.SectionNames, "127.0.0.1:2942", "bundled", 10, logSections: GameLogFollower.SectionNames);
    private readonly GameLogFollower _follower;
    private readonly string _dir = TempDir.Create();
    private readonly List<string> _changes = [];

    public GameLogFollowerTests()
    {
        _monitor = new GameMonitor(_locator, "auto");
        _follower = new GameLogFollower(_monitor, _store);
        _store.Changed += c => _changes.AddRange(c.Sections);
    }

    private void Poll() => _follower.Poll(TestContext.Current.CancellationToken);

    private string LogPath => Path.Combine(_dir, GameLogHeader.FileName);

    private void Launch(int pid, DateTimeOffset startedAt)
    {
        var install = new GameInstall("LIVE", _dir, Path.Combine(_dir, "Bin64", "StarCitizen.exe"), null, null);
        _locator.Installs = [install];
        _locator.Running = [new RunningGame(pid, install.ExePath, "LIVE")];
        _locator.Logs["LIVE"] = new GameLogHeader(startedAt, "1", "1.0", null);
        _monitor.Refresh(rescanInstalls: true);
    }

    private JsonElement Section(string name) => _store.GetSection(name)!.Data!.Value;

    private string?[] Titles => Section("log_contracts").GetProperty("contracts").EnumerateArray().Select(c => c.GetProperty("title").GetString()).ToArray();

    [Fact]
    public void Follows_the_running_session()
    {
        Poll();
        Assert.Empty(_changes);

        File.WriteAllBytes(LogPath, new LogText().Accept("m-1", "First").Bytes);
        Launch(1, LogText.Start);
        Poll();
        Assert.Equal(["First"], Titles);
        Assert.Equal(GameLogFollower.SectionNames, _changes);

        // Only what changed is published.
        _changes.Clear();
        Poll();
        Assert.Empty(_changes);
        File.AppendAllText(LogPath, new LogText().Notify("New Objective: Go there: ", "m-1", "o-1").ToString());
        Poll();
        Assert.Equal(["log_contracts", "log_activity"], _changes);

        // The data stays after the game exits, until the next session.
        _locator.Running = [];
        _monitor.Refresh(rescanInstalls: false);
        Poll();
        Assert.Equal(["First"], Titles);
        File.WriteAllBytes(LogPath, new LogText().Accept("m-2", "Another session with a longer log than the first one").Accept("m-3", "Third").Bytes);
        Launch(2, LogText.Start.AddHours(1));
        Poll();
        Assert.Equal(["Third", "Another session with a longer log than the first one"], Titles);
    }

    [Fact]
    public void Starts_over_when_the_log_is_rewritten()
    {
        File.WriteAllBytes(LogPath, new LogText().Accept("m-1", "A rather long title for a contract").Bytes);
        Launch(1, LogText.Start);
        Poll();
        File.WriteAllBytes(LogPath, new LogText().Accept("m-2", "Short").Bytes);
        Poll();
        Assert.Equal(["Short"], Titles);
    }

    [Fact]
    public void The_telemetry_tells_when_injuries_are_healed()
    {
        File.WriteAllBytes(LogPath, new LogText().Notify("Severe Injury Detected - Torso - Tier 1 Treatment Required : ").Bytes);
        Launch(1, LogText.Start);
        SetMaxHealth(60);
        Poll();
        Assert.Equal("BODY_PART_TORSO", Assert.Single(Section("log_injuries").GetProperty("injuries").EnumerateArray()).GetProperty("body_part").GetString());
        SetMaxHealth(100);
        Poll();
        Assert.Empty(Section("log_injuries").GetProperty("injuries").EnumerateArray());

        void SetMaxHealth(float max) => _store.Ingest(Frames.Decode(new TelemetryStreamResponse { Actor = new ActorFrame { Vitals = new ActorVitals { Health = new Gauge { Current = 50, Max = max } } } }));
    }
}

/// <summary>Set SC_LOGS to a folder with the game's logs (e.g. LIVE\logbackups) to read them all.</summary>
public partial class GameLogReplayTests
{
    [Fact]
    public void Real_logs_when_available()
    {
        var folder = Environment.GetEnvironmentVariable("SC_LOGS");
        if (string.IsNullOrEmpty(folder) || !Directory.Exists(folder)) Assert.Skip("SC_LOGS not set");

        int accepted = 0, ended = 0, injuries = 0, vehicles = 0, unread = 0;
        Parallel.ForEach(Directory.GetFiles(folder, "*.log"), new ParallelOptions { MaxDegreeOfParallelism = 4 }, file =>
        {
            LoadoutTracker loadout = new();
            ContractTracker contracts = new();
            InjuryTracker injury = new();
            ActivityTracker activity = new();
            var names = new HashSet<string>(StringComparer.Ordinal);
            HashSet<string> held = [], over = [];
            var lines = new LogLineReader().Read(File.ReadAllBytes(file));
            foreach (var line in lines)
            {
                loadout.Read(line);
                contracts.Read(line);
                injury.Read(line);
                activity.Read(line, ItemNames.None);

                if (line.Tag == LogTags.GameMode) Assert.Empty(contracts.Current().Contracts);
                if (line.Tag == LogTags.Notification && line.Notification is null) Interlocked.Increment(ref unread);
                if (line.Tag == LogTags.VehicleDestroyed) Interlocked.Increment(ref vehicles);
                if (line.Notification is { } n)
                {
                    foreach (Match m in OtherPlayerRegex().Matches(n.Text)) names.Add(m.Groups[1].Value);
                    if (n.MissionId is { } id && n.Kind == "Contract Accepted") held.Add(id);
                    if (n.Text.Contains("Injury Detected", StringComparison.Ordinal))
                    {
                        Assert.NotNull(InjuryTracker.Parse(n));
                        Interlocked.Increment(ref injuries);
                    }
                }
                if (ContractEnd.Parse(line) is { } end && held.Contains(end.MissionId)) over.Add(end.MissionId);
                foreach (var e in activity.Current().Events.Take(1)) Assert.DoesNotContain(names, name => e.Text.Contains(name, StringComparison.Ordinal));
            }
            loadout.Current(ItemNames.None);
            Interlocked.Add(ref accepted, held.Count);
            Interlocked.Add(ref ended, over.Count);
        });
        Assert.Equal(0, unread);
        TestContext.Current.SendDiagnosticMessage($"contracts: {accepted} accepted, {ended} ended; {injuries} injuries, {vehicles} vehicles destroyed");
    }

    [GeneratedRegex(@"(?:Joined|Left|Started By|Complete By|Friend Added:?|Party Leader:?) ([\w-]{3,})$", RegexOptions.CultureInvariant)]
    private static partial Regex OtherPlayerRegex();
}
