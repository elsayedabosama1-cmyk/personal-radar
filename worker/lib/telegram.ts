import type { Env } from '../env';
import { fetchText } from '../collectors/types';

export interface TelegramResult {
  sent: boolean;
  reason?: string;
}

export async function sendTelegram(env: Env, text: string): Promise<TelegramResult> {
  const token = env.TELEGRAM_BOT_TOKEN;
  const chatId = env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return { sent: false, reason: 'not_configured' };
  try {
    const response = await fetchText(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true })
    });
    if (!response.ok) return { sent: false, reason: `HTTP ${response.status}` };
    return { sent: true };
  } catch (error) {
    return { sent: false, reason: (error as Error).message };
  }
}
