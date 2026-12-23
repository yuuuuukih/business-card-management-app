import { isEmail, safeUrl, telDigits } from '../../shared/text';

// 名刺から読み取った文字でリンクを作る場所は、ここだけにする。
// 決まった形に合うものだけをリンクにし、合わなければリンクにしない。

export const telLink = (value: string): string | null => {
  const digits = telDigits(value);
  return /^\+?[0-9]{6,15}$/.test(digits) ? `tel:${digits}` : null;
};

export const mailLink = (value: string): string | null => {
  if (!isEmail(value)) return null;
  const at = value.lastIndexOf('@');
  return `mailto:${encodeURIComponent(value.slice(0, at))}@${value.slice(at + 1)}`;
};

export const mapLink = (value: string): string | null => (value.trim() ? `https://maps.apple.com/?q=${encodeURIComponent(value)}` : null);

export const webLink = (value: string): string | null => safeUrl(value);
