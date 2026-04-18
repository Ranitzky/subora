import { PrismaClient } from "@prisma/client";

declare global {
  // eslint-disable-next-line no-var
  var __suboraPrisma: PrismaClient | undefined;
}

export const db =
  global.__suboraPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"]
  });

if (process.env.NODE_ENV !== "production") {
  global.__suboraPrisma = db;
}
