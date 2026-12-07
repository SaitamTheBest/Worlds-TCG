using System.Security.Cryptography;

namespace web_tcg.Infrastructure;

/// <summary>Aléa du système pour tout ce qui a une valeur : boosters, pioche, tirage au sort.</summary>
public sealed class SecureRandom : Random
{
    public static new readonly SecureRandom Shared = new();
    public override int Next() => RandomNumberGenerator.GetInt32(int.MaxValue);
    public override int Next(int maxValue) => maxValue == 0 ? 0 : RandomNumberGenerator.GetInt32(maxValue);
    public override int Next(int minValue, int maxValue) => minValue == maxValue ? minValue : RandomNumberGenerator.GetInt32(minValue, maxValue);
    public override double NextDouble()
    {
        Span<byte> bytes = stackalloc byte[8];
        RandomNumberGenerator.Fill(bytes);
        return (BitConverter.ToUInt64(bytes) >> 11) * (1.0 / (1UL << 53));
    }
}
