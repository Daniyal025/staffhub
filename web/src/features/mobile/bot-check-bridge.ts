const LOCALHOST = /^http:\/\/localhost:\d+$/;

/**
 * The parent origin a framed bridge page may post its token to: its own origin (the app's web build
 * served from the portal) or, in development only, any localhost origin. Anything else gets nothing.
 */
export function allowedParentOrigin(
  param: string | null,
  own: string,
  dev: boolean,
): string | null {
  if (param === null) return null;
  if (param === own) return param;
  return dev && LOCALHOST.test(param) ? param : null;
}

/** The message a framed bridge page sends to the app's web build. */
export interface BridgeMessage {
  type: 'staffhub-bot-check';
  token: string;
}
