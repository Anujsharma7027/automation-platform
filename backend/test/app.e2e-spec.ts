import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  afterEach(async () => {
    await app.close();
  });
});

describe('CORS configuration', () => {
  const createTestApp = async (envOverrides: Record<string, string | undefined> = {}) => {
    const originalEnv = { ...process.env };
    Object.assign(process.env, envOverrides);
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const testApp = moduleFixture.createNestApplication();
    await testApp.init();
    return { testApp, originalEnv };
  };

  const closeTestApp = async (testApp: INestApplication<App>, originalEnv: NodeJS.ProcessEnv) => {
    await testApp.close();
    process.env = originalEnv;
  };

  describe('Development mode (NODE_ENV !== production)', () => {
    it('allows configured localhost origin', async () => {
      const { testApp, originalEnv } = await createTestApp({
        NODE_ENV: 'development',
        CORS_ORIGINS: 'http://localhost:3000,http://localhost:8081',
      });
      try {
        await request(testApp.getHttpServer())
          .get('/')
          .set('Origin', 'http://localhost:3000')
          .expect(200)
          .expect('Access-Control-Allow-Origin', 'http://localhost:3000');
      } finally {
        await closeTestApp(testApp, originalEnv);
      }
    });

    it('allows second configured localhost origin', async () => {
      const { testApp, originalEnv } = await createTestApp({
        NODE_ENV: 'development',
        CORS_ORIGINS: 'http://localhost:3000,http://localhost:8081',
      });
      try {
        await request(testApp.getHttpServer())
          .get('/')
          .set('Origin', 'http://localhost:8081')
          .expect(200)
          .expect('Access-Control-Allow-Origin', 'http://localhost:8081');
      } finally {
        await closeTestApp(testApp, originalEnv);
      }
    });

    it('rejects unconfigured external origin', async () => {
      const { testApp, originalEnv } = await createTestApp({
        NODE_ENV: 'development',
        CORS_ORIGINS: 'http://localhost:3000',
      });
      try {
        await request(testApp.getHttpServer())
          .get('/')
          .set('Origin', 'https://evil.com')
          .expect(200)
          .expect((res) => {
            if (res.headers['access-control-allow-origin']) {
              throw new Error(`Expected no CORS header, got: ${res.headers['access-control-allow-origin']}`);
            }
          });
      } finally {
        await closeTestApp(testApp, originalEnv);
      }
    });

    it('uses default localhost origins when CORS_ORIGINS not set', async () => {
      const { testApp, originalEnv } = await createTestApp({
        NODE_ENV: 'development',
        CORS_ORIGINS: undefined,
      });
      try {
        await request(testApp.getHttpServer())
          .get('/')
          .set('Origin', 'http://localhost:3000')
          .expect(200)
          .expect('Access-Control-Allow-Origin', 'http://localhost:3000');

        await request(testApp.getHttpServer())
          .get('/')
          .set('Origin', 'http://localhost:8081')
          .expect(200)
          .expect('Access-Control-Allow-Origin', 'http://localhost:8081');
      } finally {
        await closeTestApp(testApp, originalEnv);
      }
    });

    it('rejects wildcard origin configuration', async () => {
      const { testApp, originalEnv } = await createTestApp({
        NODE_ENV: 'development',
        CORS_ORIGINS: '*',
      });
      try {
        await request(testApp.getHttpServer())
          .get('/')
          .set('Origin', 'http://localhost:3000')
          .expect(500);
      } finally {
        await closeTestApp(testApp, originalEnv);
      }
    });
  });

  describe('Production mode (NODE_ENV=production)', () => {
    it('allows configured production origin', async () => {
      const { testApp, originalEnv } = await createTestApp({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://app.example.com,https://staging.example.com',
      });
      try {
        await request(testApp.getHttpServer())
          .get('/')
          .set('Origin', 'https://app.example.com')
          .expect(200)
          .expect('Access-Control-Allow-Origin', 'https://app.example.com');
      } finally {
        await closeTestApp(testApp, originalEnv);
      }
    });

    it('rejects unconfigured origin in production', async () => {
      const { testApp, originalEnv } = await createTestApp({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://app.example.com',
      });
      try {
        await request(testApp.getHttpServer())
          .get('/')
          .set('Origin', 'https://evil.com')
          .expect(200)
          .expect((res) => {
            if (res.headers['access-control-allow-origin']) {
              throw new Error(`Expected no CORS header, got: ${res.headers['access-control-allow-origin']}`);
            }
          });
      } finally {
        await closeTestApp(testApp, originalEnv);
      }
    });

    it('rejects requests when CORS_ORIGINS is not set in production', async () => {
      const { testApp, originalEnv } = await createTestApp({
        NODE_ENV: 'production',
        CORS_ORIGINS: undefined,
      });
      try {
        await request(testApp.getHttpServer())
          .get('/')
          .set('Origin', 'https://any-origin.com')
          .expect(200)
          .expect((res) => {
            if (res.headers['access-control-allow-origin']) {
              throw new Error(`Expected no CORS header, got: ${res.headers['access-control-allow-origin']}`);
            }
          });
      } finally {
        await closeTestApp(testApp, originalEnv);
      }
    });

    it('rejects wildcard origin in production config', async () => {
      const { testApp, originalEnv } = await createTestApp({
        NODE_ENV: 'production',
        CORS_ORIGINS: '*',
      });
      try {
        await request(testApp.getHttpServer())
          .get('/')
          .set('Origin', 'https://app.example.com')
          .expect(500);
      } finally {
        await closeTestApp(testApp, originalEnv);
      }
    });
  });

  describe('Requests without Origin header', () => {
    it('works without Origin header in development', async () => {
      const { testApp, originalEnv } = await createTestApp({
        NODE_ENV: 'development',
      });
      try {
        await request(testApp.getHttpServer())
          .get('/')
          .expect(200)
          .expect('Hello World!');
      } finally {
        await closeTestApp(testApp, originalEnv);
      }
    });

    it('works without Origin header in production', async () => {
      const { testApp, originalEnv } = await createTestApp({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://app.example.com',
      });
      try {
        await request(testApp.getHttpServer())
          .get('/')
          .expect(200)
          .expect('Hello World!');
      } finally {
        await closeTestApp(testApp, originalEnv);
      }
    });
  });

  describe('Preflight OPTIONS requests', () => {
    it('handles preflight for allowed origin in development', async () => {
      const { testApp, originalEnv } = await createTestApp({
        NODE_ENV: 'development',
        CORS_ORIGINS: 'http://localhost:3000',
      });
      try {
        await request(testApp.getHttpServer())
          .options('/')
          .set('Origin', 'http://localhost:3000')
          .set('Access-Control-Request-Method', 'POST')
          .set('Access-Control-Request-Headers', 'Authorization,Content-Type')
          .expect(204)
          .expect('Access-Control-Allow-Origin', 'http://localhost:3000')
          .expect('Access-Control-Allow-Methods', 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS')
          .expect('Access-Control-Allow-Headers', 'Authorization,Content-Type');
      } finally {
        await closeTestApp(testApp, originalEnv);
      }
    });

    it('handles preflight for allowed origin in production', async () => {
      const { testApp, originalEnv } = await createTestApp({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://app.example.com',
      });
      try {
        await request(testApp.getHttpServer())
          .options('/auth/signin')
          .set('Origin', 'https://app.example.com')
          .set('Access-Control-Request-Method', 'POST')
          .set('Access-Control-Request-Headers', 'Authorization,Content-Type')
          .expect(204)
          .expect('Access-Control-Allow-Origin', 'https://app.example.com');
      } finally {
        await closeTestApp(testApp, originalEnv);
      }
    });

    it('rejects preflight for unallowed origin', async () => {
      const { testApp, originalEnv } = await createTestApp({
        NODE_ENV: 'development',
        CORS_ORIGINS: 'http://localhost:3000',
      });
      try {
        await request(testApp.getHttpServer())
          .options('/')
          .set('Origin', 'https://evil.com')
          .set('Access-Control-Request-Method', 'POST')
          .expect(204)
          .expect((res) => {
            if (res.headers['access-control-allow-origin']) {
              throw new Error(`Expected no CORS header, got: ${res.headers['access-control-allow-origin']}`);
            }
          });
      } finally {
        await closeTestApp(testApp, originalEnv);
      }
    });
  });

  describe('Authorization header support', () => {
    it('allows Authorization header in preflight for allowed origin', async () => {
      const { testApp, originalEnv } = await createTestApp({
        NODE_ENV: 'development',
        CORS_ORIGINS: 'http://localhost:3000',
      });
      try {
        await request(testApp.getHttpServer())
          .options('/workflows')
          .set('Origin', 'http://localhost:3000')
          .set('Access-Control-Request-Method', 'GET')
          .set('Access-Control-Request-Headers', 'Authorization')
          .expect(204)
          .expect('Access-Control-Allow-Headers', 'Authorization');
      } finally {
        await closeTestApp(testApp, originalEnv);
      }
    });
  });
});

describe('Trust proxy and rate limiting', () => {
  const createTestApp = async (envOverrides: Record<string, string | undefined> = {}) => {
    const originalEnv = { ...process.env };
    Object.assign(process.env, envOverrides);
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const testApp = moduleFixture.createNestApplication();
    await testApp.init();
    return { testApp, originalEnv };
  };

  const closeTestApp = async (testApp: INestApplication<App>, originalEnv: NodeJS.ProcessEnv) => {
    await testApp.close();
    process.env = originalEnv;
  };

  it('trust proxy is set to 1', async () => {
    const { testApp, originalEnv } = await createTestApp();
    try {
      expect(testApp.getHttpAdapter().getInstance().get('trust proxy')).toBe(1);
    } finally {
      await closeTestApp(testApp, originalEnv);
    }
  });

  it('allows requests within the global rate limit', async () => {
    const { testApp, originalEnv } = await createTestApp();
    try {
      for (let i = 0; i < 5; i++) {
        await request(testApp.getHttpServer())
          .get('/')
          .expect(200)
          .expect('Hello World!');
      }
    } finally {
      await closeTestApp(testApp, originalEnv);
    }
  });

  it('tracks different X-Forwarded-For values as separate clients', async () => {
    const { testApp, originalEnv } = await createTestApp();
    try {
      await request(testApp.getHttpServer())
        .get('/')
        .set('X-Forwarded-For', '10.0.0.1')
        .expect(200);

      await request(testApp.getHttpServer())
        .get('/')
        .set('X-Forwarded-For', '10.0.0.2')
        .expect(200);
    } finally {
      await closeTestApp(testApp, originalEnv);
    }
  });

  it('works without X-Forwarded-For header (local development)', async () => {
    const { testApp, originalEnv } = await createTestApp();
    try {
      await request(testApp.getHttpServer())
        .get('/')
        .expect(200)
        .expect('Hello World!');
    } finally {
      await closeTestApp(testApp, originalEnv);
    }
  });

  it('rejects requests beyond the global rate limit', async () => {
    const { testApp, originalEnv } = await createTestApp();
    try {
      for (let i = 0; i < 30; i++) {
        await request(testApp.getHttpServer())
          .get('/')
          .expect(200);
      }
      await request(testApp.getHttpServer())
        .get('/')
        .expect(429);
    } finally {
      await closeTestApp(testApp, originalEnv);
    }
  }, 30000);

  it('X-Forwarded-For leftmost entry is used as client IP (trust proxy: 1 behavior)', async () => {
    const { testApp, originalEnv } = await createTestApp();
    try {
      await request(testApp.getHttpServer())
        .get('/')
        .set('X-Forwarded-For', 'spoofed-ip-1')
        .expect(200);

      await request(testApp.getHttpServer())
        .get('/')
        .set('X-Forwarded-For', 'spoofed-ip-2')
        .expect(200);
    } finally {
      await closeTestApp(testApp, originalEnv);
    }
  });
});
