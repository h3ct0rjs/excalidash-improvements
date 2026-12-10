import { describe, expect, it } from "vitest";
import { APP_NAME } from "../mail/appName";
import { buildPasswordResetEmail } from "../mail/templates/passwordReset";

// Fork: the password-reset mail names the instance (ExcaliMagic), not the
// project. Needs no database.
describe("password reset mail template", () => {
  const mail = buildPasswordResetEmail({
    resetUrl: "https://draw.example.test/reset-password-confirm#token=abc&x=1",
    expiresInMinutes: 30,
  });

  it("uses the instance name in the subject, the text and the HTML", () => {
    expect(APP_NAME).toBe("ExcaliMagic");
    expect(mail.subject).toBe("Reset your ExcaliMagic password");
    expect(mail.text.split("\n")[0]).toBe("Reset your ExcaliMagic password");
    expect(mail.html).toContain("for your ExcaliMagic account");
    expect(`${mail.subject}${mail.text}${mail.html}`).not.toContain(
      "ExcaliDash",
    );
  });

  it("keeps the link and its lifetime, escaping the link in the HTML", () => {
    expect(mail.text).toContain(
      "https://draw.example.test/reset-password-confirm#token=abc&x=1",
    );
    expect(mail.text).toContain("valid for 30 minutes");
    expect(mail.html).toContain(
      'href="https://draw.example.test/reset-password-confirm#token=abc&amp;x=1"',
    );
  });
});
