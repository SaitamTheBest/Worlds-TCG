using web_tcg.Data.Enums;
using web_tcg.Game.Engine;
using web_tcg.Game.Runtime;
using web_tcg.Models.Game;

namespace web_tcg.Game.Effects
{
    public sealed class GameEffectEngine
    {
        private readonly Dictionary<
            GameEffectType,
            IGameEffectHandler> _handlers;

        private readonly GameTargetResolver _targetResolver;

        public GameEffectEngine(
            IEnumerable<IGameEffectHandler> handlers,
            GameTargetResolver targetResolver)
        {
            _handlers = handlers.ToDictionary(
                x => x.EffectType);

            _targetResolver = targetResolver;
        }

        public async Task ExecuteAsync(
            GameEffectContext context,
            IEnumerable<GameEffectDefinition> effects,
            GameEffectTrigger trigger,
            CancellationToken cancellationToken = default)
        {
            foreach (var effect in effects.Where(
                         x => x.Trigger == trigger))
            {
                if (!_handlers.TryGetValue(
                        effect.Type,
                        out var handler))
                {
                    throw new InvalidOperationException(
                        $"Aucun handler enregistré pour {effect.Type}.");
                }

                var targets =
                    _targetResolver.ResolveCards(
                        context.State,
                        context.Player,
                        context.Source ?? context.Player.Leader,
                        effect,
                        context.RequestedTargetId);

                if (targets.Count == 0)
                {
                    if (effect.Target is not (GameTargetType.None or GameTargetType.FriendlyPlayer or GameTargetType.EnemyPlayer))
                    {
                        if (trigger is GameEffectTrigger.OnPlay or GameEffectTrigger.OnSkill or GameEffectTrigger.OnTalent)
                            context.Logs.Add($"L'action de {context.Source?.Name} n'a aucun bénéficiaire : aucune carte ne correspond à la cible et aux filtres de région, pays, parti ou orientation politique.");
                        continue;
                    }
                    context.Target = null;

                    await handler.ExecuteAsync(
                        context,
                        effect,
                        cancellationToken);

                    if (effect.Target is GameTargetType.FriendlyPlayer or GameTargetType.EnemyPlayer)
                        Record(context, effect, trigger, null,
                            (effect.Target == GameTargetType.EnemyPlayer ? context.Opponent : context.Player).UserId, (int)effect.Value, false);
                    continue;
                }

                var affected = 0;
                foreach (var target in targets)
                {
                    if (!new GameConditionEvaluator().AreMet(context.State,context.Player,context.Source ?? context.Player.Leader,target,context.TargetConditions)) continue;
                    affected++;
                    context.Target = target;
                    var healthBefore = target.CurrentHealth;
                    var shielded = target.HasShield;

                    await handler.ExecuteAsync(
                        context,
                        effect,
                        cancellationToken);

                    // Montant réellement appliqué pour les dégâts et soins, valeur de l'effet sinon.
                    Record(context, effect, trigger, target, null,
                        effect.Type is GameEffectType.Damage or GameEffectType.Heal
                            ? Math.Abs((target.CurrentHealth ?? 0) - (healthBefore ?? 0)) : (int)effect.Value,
                        effect.Type == GameEffectType.Damage && shielded && !target.HasShield);

                    if (effect.Type == GameEffectType.Damage && target.CurrentHealth < healthBefore)
                    {
                        var owner = context.State.GetPlayer(target.OwnerUserId);
                        foreach (var ability in target.Abilities)
                        {
                            if (!new GameConditionEvaluator().AreMet(context.State, owner, target, context.Source, ability.Conditions)) continue;
                            var reaction = new GameEffectContext { State = context.State, Player = owner, Source = target, RequestedTargetId = context.Source?.InstanceId,
                                TargetConditions = ability.Conditions.Where(GameConditionEvaluator.IsTargetCondition).ToList() };
                            await ExecuteAsync(reaction, ability.Effects, GameEffectTrigger.OnDamaged, cancellationToken);
                            context.Logs.AddRange(reaction.Logs);
                        }
                    }
                }
                if (affected == 0 && trigger is GameEffectTrigger.OnPlay or GameEffectTrigger.OnSkill or GameEffectTrigger.OnTalent)
                    context.Logs.Add($"L'action de {context.Source?.Name} n'a aucun bénéficiaire : aucune carte ne remplit les conditions.");
            }
        }

        // Les passifs sont réappliqués après chaque action : les raconter à chaque fois mentirait.
        private static void Record(GameEffectContext context, GameEffectDefinition effect, GameEffectTrigger trigger,
            GameCardState? target, string? playerId, int amount, bool absorbed)
        {
            if (trigger == GameEffectTrigger.Passive) return;
            var source = context.Source is { Zone: not (GameCardZone.Hand or GameCardZone.Deck) } shown ? shown
                : trigger == GameEffectTrigger.OnPlay ? context.Source : null;
            if (target is { Zone: GameCardZone.Hand or GameCardZone.Deck }) target = null;
            context.State.CombatEvents.Add(new GameCombatEvent(effect.Type, trigger, source?.InstanceId, source?.CardId,
                source?.Name, target?.InstanceId, playerId, amount, absorbed));
        }

        public void ValidateTargets(GameEffectContext context, IEnumerable<GameEffectDefinition> effects, GameEffectTrigger trigger)
        {
            foreach (var effect in effects.Where(e => e.Trigger == trigger))
            {
                var targets = _targetResolver.ResolveCards(context.State, context.Player, context.Source ?? context.Player.Leader, effect, context.RequestedTargetId);
                if (targets.Count == 1 && effect.Target is not (GameTargetType.AllFriendlyCharacters or GameTargetType.AllEnemyCharacters or GameTargetType.AllCharacters))
                {
                    var failure = new GameConditionEvaluator().Failure(context.State, context.Player,
                        context.Source ?? context.Player.Leader, targets[0], context.TargetConditions);
                    if (failure != null) throw new GameRuleException(failure);
                }
            }
        }
    }
}
