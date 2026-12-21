
export const CHAT_MESSAGE_EDIT_WINDOW_MINUTES = (() => {
  const envVal = Number(process.env.NEXT_PUBLIC_CHAT_MESSAGE_EDIT_WINDOW_MINUTES);
  return Number.isFinite(envVal) && envVal > 0 ? envVal : 15;
})();

export const CHAT_MESSAGE_EDIT_WINDOW_MS = CHAT_MESSAGE_EDIT_WINDOW_MINUTES * 60 * 1000;

export function isMessageWithinEditWindow(createdAt: Date | string | number): boolean {
  const createdTime = new Date(createdAt).getTime();
  if (Number.isNaN(createdTime)) return false;
  return Date.now() - createdTime <= CHAT_MESSAGE_EDIT_WINDOW_MS;
}

export function getEditWindowRemainingMs(createdAt: Date | string | number): number {
  const createdTime = new Date(createdAt).getTime();
  if (Number.isNaN(createdTime)) return 0;
  const remaining = CHAT_MESSAGE_EDIT_WINDOW_MS - (Date.now() - createdTime);
  return Math.max(0, remaining);
}
