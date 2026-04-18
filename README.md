# Subora

Single-user, self-hosted subscription manager built with Next.js App Router, TypeScript, Prisma, and PostgreSQL.

## Local setup

1. Copy `.env.example` to `.env` and update `DATABASE_URL`.
2. Install dependencies:

```bash
npm install
```

3. Generate Prisma client and push the schema:

```bash
npm run prisma:generate
npm run prisma:push
```

4. Seed default settings, categories, and starter FX rates:

```bash
npm run seed
```

5. Start the app:

```bash
npm run dev
```

## Background jobs

Refresh daily exchange rates:

```bash
npm run sync:rates
```

Dispatch due reminder events to registered browsers:

```bash
npm run reminders:dispatch
```

## Tests

```bash
npm test
npm run test:e2e
```
