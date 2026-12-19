// The Telegram bot, through the Bot API with plain HTTPS calls (no library). Architecture.md §8:
// each provider sits behind a small interface, so tests use a fake sender.

export interface TelegramMessage {
  /** HTML (Telegram's subset): <b>, <i>, <a>; everything else must be escaped. */
  html: string;
  /** An "Open" button under the message, when the link is a public https address. */
  button?: { text: string; url: string };
}

export interface TelegramSender {
  send(chatId: number | string, message: TelegramMessage): Promise<void>;
}

/** Telegram answered with an error; `blocked` when the person stopped or blocked the bot. */
export class TelegramError extends Error {
  readonly status: number;
  constructor(status: number, description: string) {
    super(`Telegram: ${status} ${description}`);
    this.status = status;
  }
  get blocked(): boolean {
    return this.status === 403;
  }
}

/** The part of a Telegram update the bot reads (https://core.telegram.org/bots/api#update). */
export interface TelegramUpdate {
  update_id: number;
  message?: {
    chat: { id: number; type: string };
    from?: { language_code?: string };
    text?: string;
  };
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export interface TelegramBot extends TelegramSender {
  setWebhook(url: string, secret: string): Promise<void>;
  deleteWebhook(): Promise<void>;
  /** Long polling, for local development: waits up to `timeout` seconds for new updates. */
  getUpdates(offset: number, timeout: number, signal?: AbortSignal): Promise<TelegramUpdate[]>;
}

export function createTelegramBot(token: string): TelegramBot {
  const call = async <T>(method: string, body: object, signal?: AbortSignal): Promise<T> => {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: signal ?? AbortSignal.timeout(65_000),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string; error_code?: number };
    if (!json.ok) throw new TelegramError(json.error_code ?? res.status, json.description ?? 'request failed');
    return json.result as T;
  };
  return {
    async send(chatId, message) {
      await call('sendMessage', {
        chat_id: chatId,
        text: message.html,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        ...(message.button ? { reply_markup: { inline_keyboard: [[{ text: message.button.text, url: message.button.url }]] } } : {}),
      });
    },
    async setWebhook(url, secret) {
      await call('setWebhook', { url, secret_token: secret, allowed_updates: ['message'] });
    },
    async deleteWebhook() {
      await call('deleteWebhook', {});
    },
    async getUpdates(offset, timeout, signal) {
      return call<TelegramUpdate[]>('getUpdates', { offset, timeout, allowed_updates: ['message'] }, signal);
    },
  };
}

/**
 * Local development: asks Telegram for new messages in a loop and hands each to `onUpdate`.
 * Returns a stop function. Staging and production use the webhook instead.
 */
export function pollTelegram(
  bot: TelegramBot,
  onUpdate: (u: TelegramUpdate) => Promise<void>,
  log?: { warn: (o: object, m: string) => void },
): () => void {
  const abort = new AbortController();
  let offset = 0;
  const loop = async () => {
    await bot.deleteWebhook().catch(() => {});
    while (!abort.signal.aborted) {
      try {
        const updates = await bot.getUpdates(offset, 50, abort.signal);
        for (const u of updates) {
          offset = u.update_id + 1;
          await onUpdate(u).catch((err) => log?.warn({ err }, 'telegram update failed'));
        }
      } catch (err) {
        if (abort.signal.aborted) return;
        log?.warn({ err }, 'telegram polling failed; retrying in 5 s');
        await new Promise((r) => setTimeout(r, 5_000));
      }
    }
  };
  void loop();
  return () => abort.abort();
}
