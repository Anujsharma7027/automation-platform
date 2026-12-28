import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { ServiceUnavailableException } from '@nestjs/common';
import { Resend } from 'resend';
import { MailService } from './mail.service';

jest.mock('resend', () => ({
  Resend: jest.fn(() => ({ emails: { send: jest.fn() } })),
}));

const resendMock = jest.mocked(Resend);
const send = jest.fn();

const config = {
  RESEND_API_KEY: 'test-api-key',
  EMAIL_FROM: 'Taskvyn <no-reply@example.com>',
};

async function createService(overrides: Record<string, string | undefined> = {}): Promise<MailService> {
  const module: TestingModule = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [() => ({ ...config, ...overrides })],
      }),
    ],
    providers: [MailService],
  }).compile();

  return module.get<MailService>(MailService);
}

describe('MailService', () => {
  beforeEach(() => {
    send.mockReset();
    resendMock.mockImplementation(() => ({ emails: { send } }) as unknown as Resend);
  });

  it('should be defined', async () => {
    await expect(createService()).resolves.toBeInstanceOf(MailService);
  });

  it('sends a verification email with the configured sender and code', async () => {
    send.mockResolvedValue({ data: { id: 'email_1' }, error: null });
    const service = await createService();

    await service.sendVerification('user@example.com', 'Anuj', '123456');

    expect(send).toHaveBeenCalledWith({
      from: config.EMAIL_FROM,
      to: 'user@example.com',
      subject: 'Verify your Taskvyn email',
      html: expect.stringContaining('123456'),
    });
  });

  it('sends a password reset email with the configured sender and code', async () => {
    send.mockResolvedValue({ data: { id: 'email_1' }, error: null });
    const service = await createService();

    await service.sendPasswordReset('user@example.com', 'Anuj', '654321');

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: config.EMAIL_FROM,
        to: 'user@example.com',
        subject: 'Your Taskvyn password reset code',
        html: expect.stringContaining('654321'),
      }),
    );
  });

  it('rejects with ServiceUnavailableException when the sender is not configured', async () => {
    const service = await createService({ EMAIL_FROM: undefined });

    await expect(service.sendVerification('user@example.com', 'Anuj', '123456')).rejects.toThrow(ServiceUnavailableException);
  });

  it('rejects with ServiceUnavailableException when the Resend API key is not configured', async () => {
    const service = await createService({ RESEND_API_KEY: undefined });

    await expect(service.sendVerification('user@example.com', 'Anuj', '123456')).rejects.toThrow(ServiceUnavailableException);
  });

  it('rejects with ServiceUnavailableException when the provider returns an error', async () => {
    send.mockResolvedValue({ data: null, error: { name: 'validation_error', message: 'invalid recipient' } });
    const service = await createService();

    await expect(service.sendVerification('user@example.com', 'Anuj', '123456')).rejects.toThrow(ServiceUnavailableException);
  });
});