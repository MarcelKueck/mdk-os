import { describe, expect, it } from "vitest";
import { createMailer, createResendMailer, createSmtpMailer, MailError, mailTransport, smtpOptions } from "./mailer";

describe("mailer", () => {
  it("picks SMTP when SMTP_HOST is set, Resend with a key and a sender, else nothing", () => {
    expect(mailTransport({})).toBeNull();
    expect(mailTransport({ SMTP_HOST: "smtp.gmail.com" })).toBeNull();
    expect(mailTransport({ SMTP_HOST: "smtp.gmail.com", SMTP_USER: "me@example.com" })).toBe("smtp");
    expect(mailTransport({ RESEND_API_KEY: "re_123" })).toBeNull();
    expect(mailTransport({ RESEND_API_KEY: "re_123", MAIL_FROM: "MDK OS <os@example.com>" })).toBe("resend");
    expect(
      mailTransport({ SMTP_HOST: "smtp.gmail.com", SMTP_USER: "me@example.com", RESEND_API_KEY: "re_123", MAIL_FROM: "os@example.com" }),
    ).toBe("smtp");
    expect(createMailer({})).toBeNull();
    expect(createMailer({ SMTP_HOST: "smtp.gmail.com", SMTP_USER: "me@example.com" })?.from).toBe("me@example.com");
    expect(createMailer({ SMTP_HOST: "smtp.gmail.com", SMTP_USER: "me@example.com", MAIL_FROM: "MDK OS <me@example.com>" })?.from).toBe(
      "MDK OS <me@example.com>",
    );
  });

  it("uses TLS on 465 and requires STARTTLS elsewhere before sending credentials", () => {
    expect(smtpOptions({ SMTP_HOST: "smtp.gmail.com", SMTP_USER: "me@example.com", SMTP_PASSWORD: "app password" })).toMatchObject({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      requireTLS: false,
      auth: { user: "me@example.com", pass: "app password" },
    });
    expect(smtpOptions({ SMTP_HOST: "smtp.gmail.com", SMTP_PORT: "587", SMTP_USER: "me@example.com" })).toMatchObject({
      port: 587,
      secure: false,
      requireTLS: true,
    });
    // A local test server without login needs neither.
    expect(smtpOptions({ SMTP_HOST: "localhost", SMTP_PORT: "1025" })).toMatchObject({ secure: false, requireTLS: false, auth: undefined });
    expect(smtpOptions({ SMTP_HOST: "mail.example.com", SMTP_PORT: "2465", SMTP_SECURE: "true" }).secure).toBe(true);
  });

  it("sends over SMTP with the sender and the attachments", async () => {
    const sent: unknown[] = [];
    const mailer = createSmtpMailer({ host: "smtp.example.com" }, "os@example.com", async (mail) => {
      sent.push(mail);
    });
    await mailer.send({
      to: "me@example.com",
      subject: "Hallo",
      text: "Text",
      html: "<p>Text</p>",
      attachments: [{ filename: "zeiten.csv", content: "a;b", contentType: "text/csv" }],
    });
    expect(sent).toEqual([
      {
        from: "os@example.com",
        to: "me@example.com",
        subject: "Hallo",
        text: "Text",
        html: "<p>Text</p>",
        attachments: [{ filename: "zeiten.csv", content: "a;b", contentType: "text/csv" }],
      },
    ]);

    const failing = createSmtpMailer({ host: "smtp.example.com" }, "os@example.com", async () => {
      throw new Error("535 Username and Password not accepted");
    });
    await expect(failing.send({ to: "me@example.com", subject: "x", text: "x", html: "x" })).rejects.toThrow(
      new MailError("SMTP delivery failed: 535 Username and Password not accepted"),
    );
  });

  it("sends through the Resend API with base64 attachments and reports its errors", async () => {
    const requests: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      requests.push({ url, init });
      return new Response(JSON.stringify({ id: "email_1" }), { status: 200 });
    }) as unknown as typeof fetch;
    const mailer = createResendMailer("re_key", "MDK OS <os@example.com>", fetchImpl);
    await mailer.send({
      to: "me@example.com",
      subject: "Monatsabschluss",
      text: "Text",
      html: "<p>Text</p>",
      attachments: [{ filename: "zeiten_2026-11.csv", content: "Datum;Dauer\n", contentType: "text/csv" }],
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe("https://api.resend.com/emails");
    expect(new Headers(requests[0]!.init.headers).get("authorization")).toBe("Bearer re_key");
    expect(JSON.parse(String(requests[0]!.init.body))).toEqual({
      from: "MDK OS <os@example.com>",
      to: ["me@example.com"],
      subject: "Monatsabschluss",
      text: "Text",
      html: "<p>Text</p>",
      attachments: [{ filename: "zeiten_2026-11.csv", content: Buffer.from("Datum;Dauer\n").toString("base64") }],
    });

    const rejecting = createResendMailer("re_key", "os@example.com", (async () =>
      new Response(JSON.stringify({ message: "The domain is not verified" }), { status: 403 })) as unknown as typeof fetch);
    await expect(rejecting.send({ to: "me@example.com", subject: "x", text: "x", html: "x" })).rejects.toThrow(/Resend answered 403: .*not verified/);
  });
});
