// ============================================================
// Reaching the person you invite: clean up the email / WhatsApp
// number typed in the Invite dialog and build the message, the
// wa.me link and the mailto: link. Pure functions, shared by the
// dialog and the invitations API.
// ============================================================

export const MAX_INVITE_EMAIL_LEN = 254;

/** Lower-cased email, or null when it doesn't look like one. */
export function cleanInviteEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  if (!v || v.length > MAX_INVITE_EMAIL_LEN) return null;
  return /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(v) ? v : null;
}

/**
 * Digits of a WhatsApp number in international form (no +), or null.
 * A 10-digit number is taken as Indian and gets 91 in front, since
 * the team works from India; anything else must include its country code.
 */
export function cleanInvitePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let digits = raw.replace(/[^\d]/g, '');
  if (raw.trim().startsWith('00')) digits = digits.replace(/^00/, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

export interface InviteMessageInput {
  teamName: string;
  inviteeName?: string | null;
  roleLabel: string;
  days: number;
  url: string;
}

export function inviteSubject(teamName: string): string {
  return `You're invited to join ${teamName} on the CRM`;
}

export function inviteMessage(i: InviteMessageInput): string {
  const hello = i.inviteeName?.trim() ? `Hi ${i.inviteeName.trim()},` : 'Hi,';
  const dayWord = i.days === 1 ? 'day' : 'days';
  return [
    hello,
    '',
    `You've been invited to join ${i.teamName} on our CRM as ${i.roleLabel}.`,
    `Open this link to create your login (or sign in) and join: ${i.url}`,
    '',
    `The link works once and expires in ${i.days} ${dayWord}.`,
  ].join('\n');
}

export function whatsappInviteUrl(phoneDigits: string | null, message: string): string {
  const to = phoneDigits ? phoneDigits : '';
  return `https://wa.me/${to}?text=${encodeURIComponent(message)}`;
}

export function mailtoInviteUrl(email: string, subject: string, message: string): string {
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Simple HTML version of the invite for the CRM to email. */
export function inviteEmailHtml(i: InviteMessageInput): string {
  const hello = i.inviteeName?.trim() ? `Hi ${escapeHtml(i.inviteeName.trim())},` : 'Hi,';
  const dayWord = i.days === 1 ? 'day' : 'days';
  const url = escapeHtml(i.url);
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f5f5f4;font-family:Arial,Helvetica,sans-serif;color:#1c1917">
<table role="presentation" width="100%" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:8px;padding:28px">
<tr><td>
<p style="margin:0 0 12px">${hello}</p>
<p style="margin:0 0 20px">You've been invited to join <strong>${escapeHtml(i.teamName)}</strong> on our CRM as <strong>${escapeHtml(i.roleLabel)}</strong>.</p>
<p style="margin:0 0 20px"><a href="${url}" style="display:inline-block;background:#8b6a3e;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:bold">Accept invite</a></p>
<p style="margin:0 0 8px;font-size:13px;color:#57534e">Or paste this link into your browser:<br><a href="${url}" style="color:#8b6a3e;word-break:break-all">${url}</a></p>
<p style="margin:16px 0 0;font-size:13px;color:#57534e">The link works once and expires in ${i.days} ${dayWord}. If you weren't expecting this, you can ignore it.</p>
</td></tr></table></body></html>`;
}
