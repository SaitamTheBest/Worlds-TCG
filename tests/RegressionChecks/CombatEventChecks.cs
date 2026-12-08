using web_tcg.Controllers;
using web_tcg.Data.Enums;
using web_tcg.Game.Engine;
using web_tcg.Game.Effects;
using web_tcg.Game.Runtime;
using web_tcg.Services;

public static class CombatEventChecks
{
    public static async Task RunAsync(Action<bool,string> check)
    {
        GameCardState Card(string owner,CardType type=CardType.Character) => new() { OwnerUserId=owner,ControllerUserId=owner,Name="Mise en scène",Type=type,
            Zone=type==CardType.Leader?GameCardZone.Leader:GameCardZone.CharacterBoard,CurrentHealth=100,BaseHealth=100,MaxHealth=100 };
        var state=new GameState {Status=GameMatchStatus.InProgress,ActivePlayerId="a",TurnNumber=5,
            PlayerOne=new() {UserId="a",Leader=Card("a",CardType.Leader),TurnsPlayed=3,Money=100},
            PlayerTwo=new() {UserId="b",Leader=Card("b",CardType.Leader),TurnsPlayed=3,Money=100}};
        var victim=Card("b");state.PlayerTwo.Characters[0]=victim;
        var secret=Card("b");secret.Zone=GameCardZone.Hand;state.PlayerTwo.Hand.Add(secret);
        var attacker=state.PlayerOne.Leader;
        attacker.Abilities.Add(new GameAbilityState {Id=1,Type=AbilityType.Skill,Effects=new() {
            new() {Type=GameEffectType.Damage,Trigger=GameEffectTrigger.OnSkill,Target=GameTargetType.EnemyCharacter,Value=10}}});
        var engine=new GameEngine(new GameEffectEngine(new IGameEffectHandler[]{new DamageEffectHandler()},new GameTargetResolver()),new GameConditionEvaluator());
        await engine.UseAbilityAsync(state,"a",attacker.InstanceId,1,victim.InstanceId);

        var seen=new GameStateProjector().Project(state,"a").Events;
        check(seen.Count==1&&seen[0].SourceId==attacker.InstanceId&&seen[0].TargetId==victim.InstanceId&&seen[0].Amount==10&&!seen[0].Absorbed,
            "combat : une attaque validée produit un événement avec source, cible et montant");
        var wire=System.Text.Json.JsonSerializer.Serialize(new GameStateProjector().Project(state,"a"));
        check(!wire.Contains(secret.InstanceId.ToString()),"combat : la main adverse reste absente du message envoyé");
        var restored=System.Text.Json.JsonSerializer.Deserialize<GameState>(System.Text.Json.JsonSerializer.Serialize(state))!;
        check(restored.CombatEvents.Count==0,"combat : les événements ne sont pas sauvegardés, une reconnexion ne rejoue rien");
        check(await new GameController(null!,null!,null!,null!,null!)
                .Lab(new CardImageChecks.ImageEnvironment { EnvironmentName = "Production" }) is Microsoft.AspNetCore.Mvc.NotFoundResult,
            "combat : le laboratoire d'animation n'existe pas en production");
    }
}
