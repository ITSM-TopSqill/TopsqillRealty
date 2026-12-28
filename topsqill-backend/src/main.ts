import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, NestFastifyApplication } from "@nestjs/platform-fastify";
import { ValidationPipe, Logger } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module";
import { env, isProd } from "./common/env";
import { isLocalStorage } from "./media/storage";
import { AutonomousGrowthService } from "./competitive-intelligence/autonomous-growth.service";
import { GrowthAutopilotService } from "./growth-autopilot/growth-autopilot.service";

async function bootstrap() {
  // Video uploads for listing import need more room than the 2 MB default. Only that route gets it.
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    // Fastify handles roughly twice the requests per second of Express on the same CPU.
    // Trust only the proxies we know sit in front of us (a number of hops, not
    // `true`), so a client-supplied X-Forwarded-For cannot choose `req.ip`.
    new FastifyAdapter({ trustProxy: env.TRUST_PROXY_HOPS ? (_addr: string, hop: number) => hop < env.TRUST_PROXY_HOPS : false, bodyLimit: 2 * 1024 * 1024, disableRequestLogging: true }),
    // Keeps the exact request bytes on `req.rawBody`: Meta signs webhooks over
    // the raw body, which re-serialising the parsed JSON does not reproduce.
    { bufferLogs: true, rawBody: true },
  );
  app.getHttpAdapter().getInstance().addHook("onRoute", (routeOptions) => {
    if (/\/listings\/import\/(video$|combined$|upload\/)|\/media\/slideshow$/.test(routeOptions.url)) routeOptions.bodyLimit = 25 * 1024 * 1024;
  });

  await app.register(import("@fastify/helmet"), { contentSecurityPolicy: false });

  // A POST with no body (Like, Connect, Accept) is fine even if the client
  // labels it as JSON: Fastify would otherwise reject it with "Body cannot be
  // empty", which is how those buttons silently failed.
  app.getHttpAdapter().getInstance().addHook("onRequest", async (req: { headers: Record<string, string | string[] | undefined> }) => {
    const h = req.headers;
    const noBody = !h["transfer-encoding"] && (h["content-length"] === undefined || h["content-length"] === "0");
    if (noBody && h["content-type"]) delete h["content-type"];
  });

  // Local development keeps files on disk, so the browser uploads straight to
  // the API: accept raw file bodies on that one route. On Google Cloud files go
  // to Cloud Storage and the API never receives them.
  if (isLocalStorage) {
    app.getHttpAdapter().getInstance().addContentTypeParser(
      /^(image|video|model)\/|^application\/(pdf|octet-stream)/,
      { parseAs: "buffer", bodyLimit: 500 * 1024 * 1024 },
      (_req: unknown, body: Buffer, done: (err: Error | null, body?: Buffer) => void) => done(null, body),
    );
  }
  await app.register(import("@fastify/compress"), { encodings: ["br", "gzip"], threshold: 1024 });

  app.enableCors({
    // The site (topsqill.tech and its subdomains, the older topsqill.ai) and Vercel previews.
    origin: isProd() ? [/^https:\/\/([a-z0-9-]+\.)*topsqill\.(tech|ai)$/, /^https:\/\/topsqill-[a-z0-9-]+\.vercel\.app$/] : true,
    credentials: true,
    // The default list stops at POST, which blocked uploads (PUT) and edits (PATCH).
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
    maxAge: 86400,
  });

  app.useGlobalPipes(new ValidationPipe({
    transform: true, whitelist: true, forbidNonWhitelisted: false,
    transformOptions: { enableImplicitConversion: false },
  }));

  if (!isProd()) {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder()
      .setTitle("Topsqill.ai API").setVersion("1.0")
      .addBearerAuth().build());
    SwaggerModule.setup("docs", app, doc);
  }

  // Cloud Run sends SIGTERM before stopping a container: finish in-flight work first.
  app.enableShutdownHooks();

  await app.listen({ port: env.PORT, host: "0.0.0.0" });
  new Logger("bootstrap").log(`Topsqill.ai API listening on ${env.PORT} (${env.NODE_ENV})`);

  // Autonomous Growth Strategist (Module 13): checked every 15 minutes. Lives here, not in
  // worker/, so it reuses MarketGapAnalysisService/CompetitiveStrategyService/
  // AudienceStrategyService directly - one source of truth for what counts as a real,
  // evidence-grounded suggestion - instead of re-implementing their prompts in raw SQL.
  // Each due business is claimed with a single conditional UPDATE before it's worked
  // (see AutonomousGrowthService.claim), so running more than one API instance never
  // double-runs the same business.
  const autonomousGrowth = app.get(AutonomousGrowthService);
  // First pass a minute after start too, so frequent deploys never keep pushing it back.
  setTimeout(() => autonomousGrowth.runDueBusinesses().catch((e) => new Logger("autonomous-growth").error(e.message)), 90_000);
  setInterval(() => autonomousGrowth.runDueBusinesses().catch((e) => new Logger("autonomous-growth").error(e.message)), 15 * 60_000);
  // Autopilot (research → ads → launch → optimise → end losers → report): every 15 minutes, each
  // switched-on business at most every 6 hours, claimed with one UPDATE so instances never double-run it.
  const autopilot = app.get(GrowthAutopilotService);
  setTimeout(() => autopilot.tick().catch((e) => new Logger("autopilot").error(e.message)), 60_000);
  setInterval(() => autopilot.tick().catch((e) => new Logger("autopilot").error(e.message)), 15 * 60_000);
}
bootstrap();
