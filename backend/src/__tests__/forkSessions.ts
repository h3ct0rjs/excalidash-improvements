// Fork: two signed-in users for integration tests of the fork's routes.
import request from "supertest";
import bcrypt from "bcrypt";
import jwt, { SignOptions } from "jsonwebtoken";
import { StringValue } from "ms";
import { PrismaClient } from "../generated/client";
import { config } from "../config";

export type ForkSession = {
  user: { id: string; email: string };
  token: string;
  agent: any;
  csrfHeader: string;
  csrfToken: string;
};

const USER_AGENT = "vitest-fork";

export const enableAuth = (prisma: PrismaClient) =>
  prisma.systemConfig.upsert({
    where: { id: "default" },
    update: { authEnabled: true, registrationEnabled: false },
    create: { id: "default", authEnabled: true, registrationEnabled: false },
  });

export const createForkSession = async (
  prisma: PrismaClient,
  app: any,
  email: string,
): Promise<ForkSession> => {
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash("password123", 10),
      name: email.split("@")[0],
      role: "USER",
      isActive: true,
    },
    select: { id: true, email: true },
  });
  const signOptions: SignOptions = {
    expiresIn: config.jwtAccessExpiresIn as StringValue,
  };
  const token = jwt.sign(
    { userId: user.id, email: user.email, type: "access" },
    config.jwtSecret,
    signOptions,
  );
  const agent = request.agent(app);
  const csrf = await agent.get("/csrf-token").set("User-Agent", USER_AGENT);
  return {
    user,
    token,
    agent,
    csrfHeader: csrf.body.header,
    csrfToken: csrf.body.token,
  };
};

/** A request of `session`, signed in and with its CSRF token. */
export const forkCall = (
  session: ForkSession,
  method: "get" | "post" | "put" | "delete",
  url: string,
) =>
  session.agent[method](url)
    .set("User-Agent", USER_AGENT)
    .set("Authorization", `Bearer ${session.token}`)
    .set(session.csrfHeader, session.csrfToken);
