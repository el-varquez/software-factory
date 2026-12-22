export const PUBLIC_WORDS = [
  'clickup',
  'railway',
  'make.com',
  'make scenario',
  'bypasspermissions',
  'statusline',
  'status line',
  'status-line',
  'claude vault',
  'fable',
];

export const VERSIONED_MODEL = /(opus|sonnet|haiku)[ -]?\d/i;

export const CLOUD_DRIVE_WORD = new RegExp(['one', 'drive'].join(''), 'i');

export const HOME_PATHS = [
  /[A-Za-z]:[\\/]+Users[\\/]+[^\/\\"'<>\s]+/,
  /\/Users\/[^\/\\"'<>\s]+/,
  /\/home\/(?!runner(?![^\/\\"'<>\s]))[^\/\\"'<>\s]+/,
];

export const EMAIL_ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export const ALLOWED_EMAIL_ENDINGS = [
  '@users.noreply.github.com',
  'noreply@github.com',
  'noreply@anthropic.com',
  '@example.com',
  '@example.org',
];

export const NOREPLY_IDENTITY = /^\d+\+[A-Za-z0-9-]+@users\.noreply\.github\.com$/;

export const P6_EXEMPT = ['server/src/checks/privacy-rules.js', 'server/tests/checks/'];
