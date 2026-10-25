import express from "express";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import * as oidc from "openid-client";
type Row = Record<string, any>;
type Context = {
  db: Record<string, Row[]>;
  id: () => string;
  now: () => string;
  persist: () => void;
  fail: (status: number, message: string) => never;
  audit: (user: Row, message: string) => void;
  passwordMatches: (password: string, hash: string) => boolean;
  passwordHash: (password: string) => string;
  cookie: (req: any) => string | undefined;
  openSession: (res: any, user: Row, info?: Row) => void;
  publicUser: (user: Row) => Row;
  verifyFactor: (user: Row, code: string) => boolean;
  vault: { seal: (value: string) => string; open: (value: string) => string };
  isOperator: (user: Row) => boolean;
};
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const text = (v: any, max = 500) =>
  String(v || "")
    .trim()
    .slice(0, max);
const route =
  (fn: (req: any, res: any) => any) => (req: any, res: any, next: any) =>
    Promise.resolve()
      .then(() => fn(req, res))
      .catch(next);
export function identityConfig(
  env: Record<string, string | undefined> = process.env,
) {
  const values = [
    env.INVOZIO_SSO_ISSUER,
    env.INVOZIO_SSO_CLIENT_ID,
    env.INVOZIO_SSO_CLIENT_SECRET,
    env.INVOZIO_SSO_ORG_ID,
  ];
  if (values.some(Boolean) && !values.every(Boolean))
    throw new Error(
      "Configure SSO issuer, client ID, client secret and organization ID together.",
    );
  if (values.every(Boolean)) {
    const url = new URL(values[0]!);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error("SSO issuer must be an HTTPS issuer URL.");
    if (!env.APP_URL?.startsWith("https://"))
      throw new Error("SSO requires a public HTTPS APP_URL.");
  }
  if (
    !!env.INVOZIO_SCIM_TOKEN !== !!env.INVOZIO_SCIM_ORG_ID ||
    (env.INVOZIO_SCIM_TOKEN && env.INVOZIO_SCIM_TOKEN.length < 32)
  )
    throw new Error(
      "Configure a SCIM organization ID and a provisioning token of at least 32 characters together.",
    );
  return { sso: values.every(Boolean), scim: !!env.INVOZIO_SCIM_TOKEN };
}
export function enterpriseAuth(ctx: Context) {
  const { db, id, now, persist, fail, audit } = ctx;
  const publicRouter = express.Router(),
    privateRouter = express.Router(),
    scimRouter = express.Router();
  const cookieValue = (req: any, name: string) =>
    (req.headers.cookie || "")
      .split(";")
      .map((v: string) => v.trim())
      .find((v: string) => v.startsWith(name + "="))
      ?.slice(name.length + 1) || "";
  const session = (req: any) =>
    db.sessions.find(
      (s) =>
        s.userId === req.user.id && s.tokenHash === hash(ctx.cookie(req) || ""),
    );
  function reauthenticate(req: any) {
    if (req.user.demo)
      fail(409, "Create a real workspace to enroll a passkey.");
    const current = session(req),
      recent =
        current &&
        Date.parse(current.ssoVerifiedAt || current.passkeyVerifiedAt || "") >
          Date.now() - 300000;
    if (
      !recent &&
      (String(req.body.password || "").length > 200 ||
        !ctx.passwordMatches(
          String(req.body.password || ""),
          req.user.passwordHash,
        ))
    )
      fail(
        401,
        "Confirm your current password or sign in again with your company account/passkey.",
      );
    if (
      req.user.mfaEnabled &&
      !ctx.verifyFactor(req.user, text(req.body.code, 40))
    )
      fail(401, "Enter a current authenticator or unused recovery code.");
  }
  function origin(req: any) {
    const url = new URL(
      process.env.APP_URL || `${req.protocol}://${req.get("host")}`,
    );
    if (
      url.protocol !== "https:" &&
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    )
      fail(503, "Passkeys require HTTPS or a loopback development origin.");
    return { expectedOrigin: url.origin, rpID: url.hostname };
  }
  const challengeCookie = {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/passkeys",
    maxAge: 300000,
  };
  function saveChallenge(
    req: any,
    res: any,
    kind: string,
    challenge: string,
    userId?: string,
  ) {
    db.auth_challenges = db.auth_challenges.filter((c) => c.expiresAt > now());
    if (db.auth_challenges.length >= 10000)
      fail(429, "Authentication capacity reached. Retry later.");
    const token = randomBytes(32).toString("hex"),
      row: Row = {
        id: id(),
        tokenHash: hash(token),
        kind,
        challenge,
        userId: userId || null,
        ...origin(req),
        expiresAt: new Date(Date.now() + 300000).toISOString(),
      };
    db.auth_challenges.push(row);
    res.cookie("invozio_passkey", token, challengeCookie);
    persist();
    return row;
  }
  function takeChallenge(req: any, res: any, kind: string) {
    const token = cookieValue(req, "invozio_passkey"),
      challenge = db.auth_challenges.find(
        (c) =>
          c.tokenHash === hash(token) && c.kind === kind && c.expiresAt > now(),
      );
    if (!challenge)
      fail(
        401,
        "This authentication request is invalid or expired. Start again.",
      );
    db.auth_challenges = db.auth_challenges.filter((c) => c !== challenge);
    res.clearCookie("invozio_passkey", { path: challengeCookie.path });
    persist();
    return challenge;
  }
  privateRouter.get(
    "/auth/passkeys",
    route((req, res) =>
      res.json({
        passkeys: db.passkeys
          .filter((p) => p.userId === req.user.id && !p.revokedAt)
          .map((p) => ({
            id: p.id,
            name: p.name,
            createdAt: p.createdAt,
            lastUsedAt: p.lastUsedAt || null,
            backedUp: p.backedUp,
          })),
        ssoManaged: !!req.user.ssoOnly,
        identity: {sso:identityConfig().sso&&process.env.INVOZIO_SSO_ORG_ID===req.user.assignedOrgId,scim:identityConfig().scim&&process.env.INVOZIO_SCIM_ORG_ID===req.user.assignedOrgId},
        origin: origin(req).expectedOrigin,
      }),
    ),
  );
  privateRouter.post(
    "/auth/passkeys/register/options",
    route(async (req, res) => {
      reauthenticate(req);
      const existing = db.passkeys.filter(
        (p) => p.userId === req.user.id && !p.revokedAt,
      );
      if (existing.length >= 10)
        fail(409, "Remove an old passkey before adding another.");
      const rp = origin(req),
        options = await generateRegistrationOptions({
          rpName: "Invozio",
          rpID: rp.rpID,
          userName: req.user.email,
          userDisplayName: req.user.name,
          userID: new Uint8Array(
            createHash("sha256").update(req.user.id).digest(),
          ),
          attestationType: "none",
          authenticatorSelection: {
            residentKey: "required",
            userVerification: "required",
          },
          excludeCredentials: existing.map((p) => ({
            id: p.credentialId,
            transports: p.transports,
          })),
        });
      const c = saveChallenge(
        req,
        res,
        "register",
        options.challenge,
        req.user.id,
      );
      c.name = text(req.body.name, 100) || "My passkey";
      persist();
      res.json(options);
    }),
  );
  privateRouter.post(
    "/auth/passkeys/register/verify",
    route(async (req, res) => {
      const challenge = takeChallenge(req, res, "register");
      if (challenge.userId !== req.user.id)
        fail(401, "This registration belongs to another account.");
      let verified: any;
      try {
        verified = await verifyRegistrationResponse({
          response: req.body.response,
          expectedChallenge: challenge.challenge,
          expectedOrigin: challenge.expectedOrigin,
          expectedRPID: challenge.rpID,
          requireUserVerification: true,
        });
      } catch {
        fail(400, "Passkey verification failed. Start enrollment again.");
      }
      if (!verified.verified || !verified.registrationInfo)
        fail(400, "Passkey verification failed.");
      const info = verified.registrationInfo,
        credential = info.credential;
      if (db.passkeys.some((p) => p.credentialId === credential.id))
        fail(409, "This passkey is already registered.");
      const row = {
        id: id(),
        orgId: req.user.assignedOrgId,
        userId: req.user.id,
        name: challenge.name,
        credentialId: credential.id,
        publicKey: Buffer.from(credential.publicKey).toString("base64"),
        counter: credential.counter,
        transports: credential.transports || [],
        backedUp: info.credentialBackedUp,
        deviceType: info.credentialDeviceType,
        rpID: challenge.rpID,
        origin: challenge.expectedOrigin,
        createdAt: now(),
      };
      db.passkeys.push(row);
      audit(req.user, "Enrolled passkey");
      persist();
      res.status(201).json({ id: row.id, name: row.name });
    }),
  );
  privateRouter.post(
    "/auth/passkeys/:id/revoke",
    route((req, res) => {
      reauthenticate(req);
      const key = db.passkeys.find(
        (p) =>
          p.id === req.params.id && p.userId === req.user.id && !p.revokedAt,
      );
      if (!key) fail(404, "Passkey not found.");
      key.revokedAt = now();
      audit(req.user, "Revoked passkey");
      persist();
      res.json({ ok: true });
    }),
  );
  publicRouter.post(
    "/auth/passkeys/login/options",
    route(async (req, res) => {
      const rp = origin(req),
        options = await generateAuthenticationOptions({
          rpID: rp.rpID,
          userVerification: "required",
        });
      saveChallenge(req, res, "login", options.challenge);
      res.json(options);
    }),
  );
  publicRouter.post(
    "/auth/passkeys/login/verify",
    route(async (req, res) => {
      const challenge = takeChallenge(req, res, "login"),
        response = req.body.response;
      const key = db.passkeys.find(
          (p) =>
            p.credentialId === response?.id &&
            !p.revokedAt &&
            p.rpID === challenge.rpID &&
            p.origin === challenge.expectedOrigin,
        ),
        user =
          key &&
          db.users.find(
            (u) =>
              u.id === key.userId &&
              u.assignedOrgId === key.orgId &&
              u.isActive &&
              !u.demo,
          ),
        org =
          user &&
          db.organisations.find(
            (o) => o.id === user.assignedOrgId && o.isActive,
          );
      if (!key || !user || !org) fail(401, "Passkey sign-in failed.");
      let verified: any;
      try {
        verified = await verifyAuthenticationResponse({
          response,
          expectedChallenge: challenge.challenge,
          expectedOrigin: challenge.expectedOrigin,
          expectedRPID: challenge.rpID,
          credential: {
            id: key.credentialId,
            publicKey: new Uint8Array(Buffer.from(key.publicKey, "base64")),
            counter: key.counter,
            transports: key.transports,
          },
          requireUserVerification: true,
        });
      } catch {
        fail(401, "Passkey sign-in failed.");
      }
      if (!verified.verified) fail(401, "Passkey sign-in failed.");
      key.counter = verified.authenticationInfo.newCounter;
      key.lastUsedAt = now();
      persist();
      if (user.mfaEnabled && !ctx.verifyFactor(user, text(req.body.code, 40)))
        fail(
          401,
          "Enter a current authenticator or unused recovery code, then retry passkey sign-in.",
        );
      audit(user, "Signed in with a verified passkey");
      ctx.openSession(res, user, { passkeyVerifiedAt: now() });
      res.json({ user: ctx.publicUser(user) });
    }),
  );

  let cachedConfig: any;
  let cachedAt = 0;
  async function ssoConfig() {
    const status = identityConfig();
    if (!status.sso) fail(503, "Company sign-in is not configured.");
    if (
      !db.organisations.some(
        (o) => o.id === process.env.INVOZIO_SSO_ORG_ID && o.isActive && !o.demo,
      )
    )
      fail(503, "Company sign-in is not bound to an active real workspace.");
    if (cachedConfig && Date.now() - cachedAt < 3600000) return cachedConfig;
    try {
      cachedConfig = await oidc.discovery(
        new URL(process.env.INVOZIO_SSO_ISSUER!),
        process.env.INVOZIO_SSO_CLIENT_ID!,
        process.env.INVOZIO_SSO_CLIENT_SECRET!,
        undefined,
        { timeout: 10 },
      );
      cachedAt = Date.now();
      return cachedConfig;
    } catch {
      fail(
        503,
        "The identity provider could not be reached or its metadata is invalid.",
      );
    }
  }
  publicRouter.get(
    "/auth/sso/status",
    route((req, res) => res.json({ configured: identityConfig().sso })),
  );
  publicRouter.post(
    "/auth/sso/start",
    route(async (req, res) => {
      const config = await ssoConfig(),
        verifier = oidc.randomPKCECodeVerifier(),
        state = oidc.randomState(),
        nonce = oidc.randomNonce(),
        token = randomBytes(32).toString("hex");
      db.oidc_states = db.oidc_states.filter((s) => s.expiresAt > now());
      if (db.oidc_states.length >= 10000)
        fail(429, "Company sign-in capacity reached.");
      db.oidc_states.push({
        id: id(),
        stateHash: hash(state),
        cookieHash: hash(token),
        verifier: ctx.vault.seal(verifier),
        nonce,
        orgId: process.env.INVOZIO_SSO_ORG_ID,
        expiresAt: new Date(Date.now() + 300000).toISOString(),
      });
      res.cookie("invozio_oidc", token, {
        httpOnly: true,
        sameSite: "lax",
        secure: true,
        path: "/api/auth/sso",
        maxAge: 300000,
      });
      persist();
      const url = oidc.buildAuthorizationUrl(config, {
        redirect_uri: process.env.APP_URL + "/api/auth/sso/callback",
        scope: "openid email profile",
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        code_challenge_method: "S256",
        state,
        nonce,
      });
      res.json({ url: url.toString() });
    }),
  );
  publicRouter.get(
    "/auth/sso/callback",
    route(async (req, res) => {
      const state = text(req.query.state, 1000),
        cookieHash = hash(cookieValue(req, "invozio_oidc")),
        record = db.oidc_states.find(
          (s) =>
            s.stateHash === hash(state) &&
            s.cookieHash === cookieHash &&
            s.expiresAt > now(),
        );
      if (!record)
        fail(401, "Company sign-in expired or did not match this browser.");
      db.oidc_states = db.oidc_states.filter((s) => s !== record);
      persist();
      const config = await ssoConfig();
      let claims: any;
      try {
        const tokens = await oidc.authorizationCodeGrant(
          config,
          new URL(req.originalUrl, process.env.APP_URL),
          {
            pkceCodeVerifier: ctx.vault.open(record.verifier),
            expectedState: state,
            expectedNonce: record.nonce,
            idTokenExpected: true,
          },
        );
        claims = tokens.claims();
      } catch {
        fail(401, "Company sign-in verification failed.");
      }
      if (!claims?.sub || claims.email_verified !== true || !claims.email)
        fail(403, "Company sign-in requires a verified email claim.");
      const email = String(claims.email).toLowerCase(),
        user = db.users.find(
          (u) =>
            u.assignedOrgId === record.orgId &&
            u.email === email &&
            u.isActive &&
            !u.demo,
        );
      if (!user)
        fail(
          403,
          "Ask your workspace administrator to provision this company account.",
        );
      const linked = db.oidc_links.find((l) => l.userId === user.id);
      if (
        (linked &&
          (linked.issuer !== claims.iss || linked.subject !== claims.sub)) ||
        db.oidc_links.some(
          (l) =>
            l.issuer === claims.iss &&
            l.subject === claims.sub &&
            l.userId !== user.id,
        )
      )
        fail(403, "This provider identity is linked to a different account.");
      if (!linked)
        db.oidc_links.push({
          id: id(),
          orgId: user.assignedOrgId,
          userId: user.id,
          issuer: claims.iss,
          subject: claims.sub,
          createdAt: now(),
        });
      if (user.mfaEnabled) {
        const token = randomBytes(32).toString("hex");
        db.oidc_states.push({
          id: id(),
          kind: "mfa",
          userId: user.id,
          cookieHash: hash(token),
          expiresAt: new Date(Date.now() + 300000).toISOString(),
        });
        res.cookie("invozio_oidc", token, {
          httpOnly: true,
          sameSite: "strict",
          secure: true,
          path: "/api/auth/sso",
          maxAge: 300000,
        });
        persist();
        return res.redirect("/?sso=verify");
      }
      audit(user, "Signed in with verified company identity");
      ctx.openSession(res, user, { ssoVerifiedAt: now() });
      res.clearCookie("invozio_oidc", { path: "/api/auth/sso" });
      res.redirect("/");
    }),
  );
  publicRouter.post(
    "/auth/sso/complete",
    route((req, res) => {
      const record = db.oidc_states.find(
        (s) =>
          s.kind === "mfa" &&
          s.cookieHash === hash(cookieValue(req, "invozio_oidc")) &&
          s.expiresAt > now(),
      );
      if (!record) fail(401, "Company sign-in expired. Start again.");
      record.attempts = (record.attempts || 0) + 1;
      if (record.attempts > 5) {
        db.oidc_states = db.oidc_states.filter((s) => s !== record);
        persist();
        fail(429, "Start a new company sign-in attempt.");
      }
      const user = db.users.find(
        (u) =>
          u.id === record.userId &&
          u.isActive &&
          u.assignedOrgId === process.env.INVOZIO_SSO_ORG_ID,
      );
      if (!user || !ctx.verifyFactor(user, text(req.body.code, 40))) {
        persist();
        fail(401, "The authenticator or recovery code is invalid.");
      }
      db.oidc_states = db.oidc_states.filter((s) => s !== record);
      audit(user, "Completed company sign-in with two-factor verification");
      ctx.openSession(res, user, { ssoVerifiedAt: now() });
      res.clearCookie("invozio_oidc", { path: "/api/auth/sso" });
      res.json({ user: ctx.publicUser(user) });
    }),
  );

  scimRouter.use(
    express.json({
      type: ["application/json", "application/scim+json"],
      limit: "128kb",
    }),
  );
  scimRouter.use((req: any, res, next) => {
    try {
      const config = identityConfig();
      if (!config.scim)
        return res
          .status(404)
          .json({ detail: "Provisioning is not configured." });
      const expected = process.env.INVOZIO_SCIM_TOKEN!,
        provided = req.get("Authorization")?.match(/^Bearer (.+)$/)?.[1] || "";
      if (
        Buffer.byteLength(provided) !== Buffer.byteLength(expected) ||
        !timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
      )
        fail(401, "Provisioning authorization required.");
      const org = db.organisations.find(
        (o) =>
          o.id === process.env.INVOZIO_SCIM_ORG_ID && o.isActive && !o.demo,
      );
      if (!org)
        fail(503, "Provisioning is not bound to an active real workspace.");
      req.scimOrg = org;
      next();
    } catch (e) {
      next(e);
    }
  });
  const scimUser = (u: Row) => ({
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
    id: u.id,
    externalId: u.scimExternalId || "",
    userName: u.email,
    displayName: u.name,
    active: !!u.isActive,
    emails: [{ value: u.email, primary: true }],
    roles: [{ value: u.role }],
    meta: { resourceType: "User" },
  });
  const scopedUser = (req: any) => {
    const u = db.users.find(
      (u) => u.id === req.params.id && u.assignedOrgId === req.scimOrg.id,
    );
    if (!u) fail(404, "Provisioned user not found.");
    if (["org_admin", "super_admin"].includes(u.role) || ctx.isOperator(u))
      fail(
        403,
        "Provisioning cannot change administrator or operator accounts.",
      );
    return u;
  };
  const payload = (body: Row) => {
    const email = text(body.userName, 254).toLowerCase(),
      name = text(body.displayName || body.name?.formatted || email, 180),
      role = text(body.roles?.[0]?.value || "viewer");
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !name ||
      !["viewer", "staff", "manager", "accountant"].includes(role) ||
      (body.active !== undefined && typeof body.active !== "boolean")
    )
      fail(
        400,
        "Provide a valid email, name, active state and supported non-administrator role.",
      );
    return {
      email,
      name,
      role,
      isActive: body.active !== false,
      scimExternalId: text(body.externalId, 200),
    };
  };
  scimRouter.get("/ServiceProviderConfig", (_req, res) =>
    res.json({
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
      patch: { supported: true },
      bulk: { supported: false },
      filter: { supported: true, maxResults: 100 },
      changePassword: { supported: false },
      sort: { supported: false },
      etag: { supported: false },
      authenticationSchemes: [
        {
          type: "oauthbearertoken",
          name: "Bearer token",
          description: "Operator-configured provisioning token",
        },
      ],
    }),
  );
  scimRouter.get(
    "/Users",
    route((req, res) => {
      let users = db.users.filter(
        (u) =>
          u.assignedOrgId === req.scimOrg.id &&
          !["org_admin", "super_admin"].includes(u.role),
      );
      if (req.query.filter) {
        const match = String(req.query.filter).match(
          /^userName eq "([^"\r\n]+)"$/,
        );
        if (!match) fail(400, "Only userName eq filters are supported.");
        users = users.filter((u) => u.email === match[1].toLowerCase());
      }
      const start = Math.max(1, parseInt(req.query.startIndex) || 1),
        count = Math.min(100, Math.max(0, parseInt(req.query.count) || 100));
      res.json({
        schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
        totalResults: users.length,
        startIndex: start,
        itemsPerPage: Math.min(count, Math.max(0, users.length - start + 1)),
        Resources: users.slice(start - 1, start - 1 + count).map(scimUser),
      });
    }),
  );
  scimRouter.get(
    "/Users/:id",
    route((req, res) => res.json(scimUser(scopedUser(req)))),
  );
  scimRouter.post(
    "/Users",
    route((req, res) => {
      const values = payload(req.body);
      if (db.users.some((u) => u.email === values.email))
        fail(409, "This username is unavailable.");
      const user = {
        id: id(),
        assignedOrgId: req.scimOrg.id,
        ...values,
        ssoOnly: true,
        passwordHash: ctx.passwordHash(randomBytes(32).toString("hex")),
        createdAt: now(),
      };
      db.users.push(user);
      audit(
        {
          id: "scim",
          name: "Company provisioning",
          assignedOrgId: req.scimOrg.id,
        },
        "Provisioned team account",
      );
      persist();
      res
        .status(201)
        .location("/api/scim/v2/Users/" + user.id)
        .json(scimUser(user));
    }),
  );
  scimRouter.put(
    "/Users/:id",
    route((req, res) => {
      const user = scopedUser(req),
        values = payload(req.body);
      if (db.users.some((u) => u.id !== user.id && u.email === values.email))
        fail(409, "This username is unavailable.");
      Object.assign(user, values, { ssoOnly: true });
      db.sessions = db.sessions.filter((s) => s.userId !== user.id);
      audit(
        { name: "Company provisioning", assignedOrgId: req.scimOrg.id },
        "Updated provisioned team account",
      );
      persist();
      res.json(scimUser(user));
    }),
  );
  scimRouter.patch(
    "/Users/:id",
    route((req, res) => {
      const user = scopedUser(req),
        working = scimUser(user);
      if (
        !Array.isArray(req.body.Operations) ||
        req.body.Operations.length > 20
      )
        fail(400, "Provide SCIM patch operations.");
      for (const op of req.body.Operations) {
        if (!["replace", "add"].includes(String(op.op).toLowerCase()))
          fail(400, "Only replace/add operations are supported.");
        if (!op.path && op.value && typeof op.value === "object") {
          for (const key of Object.keys(op.value))
            if (!["active", "displayName", "userName", "roles"].includes(key))
              fail(400, "Unsupported provisioning field.");
          Object.assign(working, op.value);
        } else if (
          ["active", "displayName", "userName", "roles"].includes(op.path)
        )
          working[op.path] = op.value;
        else fail(400, "Unsupported provisioning path.");
      }
      const values = payload(working);
      if (db.users.some((u) => u.id !== user.id && u.email === values.email))
        fail(409, "This username is unavailable.");
      Object.assign(user, values, { ssoOnly: true });
      db.sessions = db.sessions.filter((s) => s.userId !== user.id);
      audit(
        { name: "Company provisioning", assignedOrgId: req.scimOrg.id },
        "Patched provisioned team account",
      );
      persist();
      res.json(scimUser(user));
    }),
  );
  scimRouter.delete(
    "/Users/:id",
    route((req, res) => {
      const user = scopedUser(req);
      user.isActive = false;
      db.sessions = db.sessions.filter((s) => s.userId !== user.id);
      audit(
        { name: "Company provisioning", assignedOrgId: req.scimOrg.id },
        "Deactivated provisioned team account",
      );
      persist();
      res.status(204).end();
    }),
  );
  scimRouter.use((error: any, _req: any, res: any, _next: any) =>
    res
      .status(error.status || 500)
      .type("application/scim+json")
      .json({
        schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
        status: String(error.status || 500),
        detail: error.status
          ? error.message
          : "Provisioning could not be completed.",
      }),
  );
  return { publicRouter, privateRouter, scimRouter };
}
