/**
 * Outgoing mail. With SMTP_URL set, messages go out through that server;
 * without it they are printed to the console, which is enough to follow a
 * confirmation link during development.
 */
import nodemailer, { type Transporter } from "nodemailer";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html?: string;
  headers?: Record<string, string>;
}

let transport: Transporter | null = null;

export function appUrl(path = ""): string {
  return `${(process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "")}${path}`;
}

export function mailIsConfigured(): boolean {
  return !!process.env.SMTP_URL;
}

export async function sendMail(mail: Mail): Promise<void> {
  if (!mailIsConfigured()) {
    console.log(`\n--- mail not sent (SMTP_URL is not set) ---\nTo: ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}\n---\n`);
    return;
  }
  transport ??= nodemailer.createTransport(process.env.SMTP_URL);
  await transport.sendMail({ from: process.env.MAIL_FROM || "Your Congress <digest@localhost>", ...mail });
}

export function unsubscribeHeaders(token: string): Record<string, string> {
  return {
    "List-Unsubscribe": `<${appUrl(`/api/unsubscribe?token=${token}`)}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

export function confirmationMail(to: string, token: string, place: string): Mail {
  const link = appUrl(`/subscribe/confirm?token=${token}`);
  return {
    to,
    subject: "Confirm your weekly digest from Your Congress",
    text: [
      `Someone, probably you, asked for the weekly digest for ${place} at this address.`,
      "",
      "To start receiving it, open this link:",
      link,
      "",
      "If that was not you, ignore this message and nothing will be sent.",
    ].join("\n"),
  };
}
