import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

/**
 * Verifies Firebase Authentication ID tokens without a service-account
 * private key. Firebase ID tokens are RS256 JWTs signed by Google; the
 * signature is checked against Google's public JWKS for the Secure Token
 * service, and the issuer/audience are pinned to this Firebase project.
 *
 * The expected issuer is `https://securetoken.google.com/<projectId>` and
 * the audience is `<projectId>`. Only the three social providers enabled
 * in the Firebase console (google.com, microsoft.com, github.com) are
 * accepted; password and anonymous Firebase accounts cannot use this
 * endpoint. An email is required and must be verified by the provider.
 */

export const GOOGLE_FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const FIREBASE_PROVIDERS = {
  'google.com': 'google',
  'microsoft.com': 'microsoft',
  'github.com': 'github',
} as const;

export type FirebaseSocialProvider = (typeof FIREBASE_PROVIDERS)[keyof typeof FIREBASE_PROVIDERS];

export interface FirebaseIdentity {
  uid: string;
  email: string;
  name: string | null;
  provider: FirebaseSocialProvider;
  emailVerified: boolean;
}

let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;
let cachedJwksUrl: string | null = null;

function getJwks(jwksUrl: string | null | undefined): ReturnType<typeof createRemoteJWKSet> {
  const url = jwksUrl ?? GOOGLE_FIREBASE_JWKS_URL;
  if (!cachedJwks || cachedJwksUrl !== url) {
    cachedJwks = createRemoteJWKSet(new URL(url));
    cachedJwksUrl = url;
  }
  return cachedJwks;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  projectId: string,
  jwksUrl?: string | null,
): Promise<FirebaseIdentity> {
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(idToken, getJwks(jwksUrl), {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ['RS256'],
    }));
  } catch {
    throw new Error('Invalid Firebase ID token');
  }
  const providerClaim = (payload.firebase as { sign_in_provider?: unknown } | undefined)
    ?.sign_in_provider;
  const provider =
    typeof providerClaim === 'string'
      ? FIREBASE_PROVIDERS[providerClaim as keyof typeof FIREBASE_PROVIDERS]
      : undefined;
  if (!provider) throw new Error('Firebase sign-in provider is not supported');
  if (typeof payload.sub !== 'string' || !payload.sub) {
    throw new Error('Firebase ID token has no subject');
  }
  if (typeof payload.email !== 'string' || !payload.email) {
    throw new Error('Firebase ID token has no email');
  }
  if (payload.email_verified !== true) {
    throw new Error('Firebase email is not verified');
  }
  const name = typeof payload.name === 'string' && payload.name ? payload.name : null;
  return {
    uid: payload.sub,
    email: payload.email.toLowerCase(),
    name,
    provider,
    emailVerified: true,
  };
}
