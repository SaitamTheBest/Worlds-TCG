using Microsoft.AspNetCore.Identity;
using web_tcg.Data.Entities;

namespace web_tcg.Infrastructure;

/// <summary>Refuse les mots de passe évidents. S'applique aux nouveaux mots de passe seulement.</summary>
public sealed class CommonPasswordValidator : IPasswordValidator<ApplicationUser>
{
    // shortcut: courte liste locale, pas de base de fuites ; interroger Have I Been Pwned si le besoin apparaît.
    private static readonly HashSet<string> Common = new(StringComparer.OrdinalIgnoreCase)
    {
        "1234567890", "0123456789", "123456789a", "azertyuiop", "qwertyuiop", "password123", "motdepasse",
        "motdepasse1", "azerty1234", "azerty123456", "qwerty123456", "1q2w3e4r5t", "iloveyou12", "worldstcg1", "worldstcg123"
    };

    public Task<IdentityResult> ValidateAsync(UserManager<ApplicationUser> manager, ApplicationUser user, string? password)
    {
        var weak = password != null && (Common.Contains(password) || password.Distinct().Count() < 4
            || string.Equals(password, user.UserName, StringComparison.OrdinalIgnoreCase)
            || string.Equals(password, user.Email, StringComparison.OrdinalIgnoreCase));
        return Task.FromResult(weak
            ? IdentityResult.Failed(new IdentityError { Code = "PasswordTooCommon", Description = "Ce mot de passe est trop facile à deviner." })
            : IdentityResult.Success);
    }
}
