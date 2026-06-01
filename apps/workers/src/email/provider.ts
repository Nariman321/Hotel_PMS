/**
 * Hotel PMS — абстракция email-провайдера (task 10.3, Req 19.1, 19.29).
 *
 * `EmailProvider` — единый интерфейс отправки письма. Реализации:
 *   - `ResendProvider`   — отправка через Resend API (primary, design §14.4);
 *   - `SmtpProvider`     — отправка через SMTP (nodemailer, fallback);
 *   - `TestModeProvider` — no-op для тестов/локалки (Req 19.29): письмо
 *                          не уходит реальному получателю, только лог.
 *
 * `selectProvider()` выбирает реализацию по переменным окружения
 * (design §14.4):
 *   1. `EMAIL_TEST_MODE === "true"`      → TestModeProvider;
 *   2. иначе если есть `RESEND_API_KEY`  → ResendProvider;
 *   3. иначе                              → SmtpProvider (SMTP_* env).
 *
 * Сетевые SDK (`resend`, `nodemailer`) импортируются ЛЕНИВО внутри
 * `send`, чтобы:
 *   - не тянуть тяжёлые модули в тестах TestModeProvider;
 *   - не падать на этапе импорта, если SMTP/Resend не сконфигурированы.
 */

/** Готовое к отправке письмо (уже отрендеренный шаблон). */
export interface EmailMessage {
  readonly to: string;
  readonly subject: string;
  readonly html: string;
  /** Текстовая версия (fallback для клиентов без HTML). */
  readonly text: string;
  /** Отправитель; если не задан — берётся из env провайдера. */
  readonly from?: string;
}

/** Единый интерфейс провайдера отправки (design §14.4). */
export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<void>;
}

/** Имя отправителя по умолчанию из env (общее для Resend/SMTP). */
function defaultFrom(): string {
  return process.env.EMAIL_FROM ?? "Hotel PMS <no-reply@hotel-pms.local>";
}

/**
 * TestModeProvider — ничего не отправляет (Req 19.29). Логирует факт
 * «отправки» для наблюдаемости в dev/CI. Используется, когда
 * `EMAIL_TEST_MODE=true` или нет ни Resend, ни SMTP конфигурации в тестах.
 */
export class TestModeProvider implements EmailProvider {
  public readonly name = "test";

  // eslint-disable-next-line @typescript-eslint/require-await
  public async send(message: EmailMessage): Promise<void> {
    // eslint-disable-next-line no-console
    console.log(
      `[email:test] would send "${message.subject}" to ${message.to}`,
    );
  }
}

/** ResendProvider — отправка через Resend API (primary). */
export class ResendProvider implements EmailProvider {
  public readonly name = "resend";

  public constructor(private readonly apiKey: string) {}

  public async send(message: EmailMessage): Promise<void> {
    const { Resend } = await import("resend");
    const client = new Resend(this.apiKey);
    const result = await client.emails.send({
      from: message.from ?? defaultFrom(),
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
    if (result.error) {
      // Бросаем — worker сделает retry с backoff (Req 19.4).
      throw new Error(`Resend send failed: ${result.error.message}`);
    }
  }
}

/** Конфиг SMTP из env. */
export interface SmtpConfig {
  readonly host: string;
  readonly port: number;
  readonly user?: string;
  readonly pass?: string;
  readonly secure: boolean;
}

/** Читает SMTP-конфиг из env; `null`, если хост не задан. */
export function readSmtpConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): SmtpConfig | null {
  const host = env.SMTP_HOST;
  if (!host) {
    return null;
  }
  const port = Number(env.SMTP_PORT ?? "587");
  return {
    host,
    port: Number.isFinite(port) ? port : 587,
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
    // 465 — implicit TLS; иначе STARTTLS на 587.
    secure: (env.SMTP_SECURE ?? "").toLowerCase() === "true" || port === 465,
  };
}

/** SmtpProvider — отправка через nodemailer (fallback). */
export class SmtpProvider implements EmailProvider {
  public readonly name = "smtp";

  public constructor(private readonly config: SmtpConfig) {}

  public async send(message: EmailMessage): Promise<void> {
    const nodemailer = await import("nodemailer");
    const transport = nodemailer.createTransport({
      host: this.config.host,
      port: this.config.port,
      secure: this.config.secure,
      auth:
        this.config.user && this.config.pass
          ? { user: this.config.user, pass: this.config.pass }
          : undefined,
    });
    await transport.sendMail({
      from: message.from ?? defaultFrom(),
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
  }
}

/**
 * Чистая функция выбора имени провайдера по env — выделена для
 * детерминированного юнит-теста (без конструирования сетевых клиентов).
 */
export type ProviderKind = "test" | "resend" | "smtp";

export function selectProviderKind(
  env: NodeJS.ProcessEnv = process.env,
): ProviderKind {
  if ((env.EMAIL_TEST_MODE ?? "").toLowerCase() === "true") {
    return "test";
  }
  if (env.RESEND_API_KEY) {
    return "resend";
  }
  return "smtp";
}

/**
 * Фабрика провайдера по env (design §14.4). Если выбран SMTP, но SMTP
 * не сконфигурирован — откатываемся на TestModeProvider, чтобы worker не
 * падал на старте в окружении без почты (например, локальный прогон).
 */
export function selectProvider(
  env: NodeJS.ProcessEnv = process.env,
): EmailProvider {
  const kind = selectProviderKind(env);
  if (kind === "test") {
    return new TestModeProvider();
  }
  if (kind === "resend") {
    return new ResendProvider(env.RESEND_API_KEY as string);
  }
  const smtp = readSmtpConfigFromEnv(env);
  if (!smtp) {
    return new TestModeProvider();
  }
  return new SmtpProvider(smtp);
}
