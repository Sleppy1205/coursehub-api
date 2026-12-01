import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { GraphQLModule } from '@nestjs/graphql';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { APP_GUARD, APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PassportModule } from '@nestjs/passport';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import type { Request as ExpressRequest, Response } from 'express';
import { HttpErrorFilter } from '../../common/filters/http-error.filter.js';
import { GraphqlAwareThrottlerGuard } from '../../common/guards/graphql-aware-throttler.guard.js';
import { GqlJwtAuthGuard } from '../../auth/guards/gql-jwt-auth.guard.js';
import { JwtStrategy } from '../../auth/strategies/jwt.strategy.js';
import { formatGraphqlError } from '../../config/graphql.config.js';
import { UserRole } from '../../users/user-role.enum.js';
import { CoursesService } from '../courses.service.js';
import { CoursesResolver } from './courses.resolver.js';

const JWT_SECRET = 'unit-test-secret-that-is-long-enough-123';

describe('CoursesResolver GraphQL endpoint', () => {
  let app: Awaited<ReturnType<typeof createApp>>['app'] | undefined;
  let jwtService: JwtService;
  const coursesService = {
    findAll: vi.fn(),
  };

  async function createApp() {
    const moduleRef = await Test.createTestingModule({
      imports: [
        GraphQLModule.forRoot<ApolloDriverConfig>({
          driver: ApolloDriver,
          autoSchemaFile: true,
          formatError: formatGraphqlError,
          context: ({ req, res }: { req: ExpressRequest; res: Response }) => ({
            req,
            res,
          }),
        }),
        PassportModule.register({ defaultStrategy: 'jwt' }),
        JwtModule.register({
          secret: JWT_SECRET,
          signOptions: { algorithm: 'HS256' },
        }),
        ThrottlerModule.forRoot([{ ttl: 60_000, limit: 20 }]),
      ],
      providers: [
        CoursesResolver,
        GqlJwtAuthGuard,
        JwtStrategy,
        { provide: APP_FILTER, useClass: HttpErrorFilter },
        { provide: APP_GUARD, useClass: GraphqlAwareThrottlerGuard },
        { provide: ConfigService, useValue: { getOrThrow: () => JWT_SECRET } },
        { provide: CoursesService, useValue: coursesService },
      ],
    }).compile();

    const app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    return { app, jwtService: moduleRef.get(JwtService) };
  }

  beforeEach(async () => {
    const result = await createApp();
    app = result.app;
    jwtService = result.jwtService;
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    vi.resetAllMocks();
  });

  it('rejects a courses query without a bearer token', async () => {
    const response = await request(app!.getHttpServer())
      .post('/graphql')
      .send({ query: '{ courses { items { id } } }' })
      .expect(200);

    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          extensions: expect.objectContaining({ code: 'UNAUTHENTICATED' }),
        }),
      ]),
    );
    expect(coursesService.findAll).not.toHaveBeenCalled();

    const invalidTokenResponse = await request(app!.getHttpServer())
      .post('/graphql')
      .set('Authorization', 'Bearer invalid-token')
      .send({ query: '{ courses { items { id } } }' })
      .expect(200);

    expect(invalidTokenResponse.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          extensions: expect.objectContaining({ code: 'UNAUTHENTICATED' }),
        }),
      ]),
    );
    expect(coursesService.findAll).not.toHaveBeenCalled();
  });

  it('returns a paginated course result for an authenticated request', async () => {
    const result = {
      items: [{ id: 8, title: 'GraphQL basics', level: 'beginner' }],
      meta: { total: 1, page: 1, limit: 5, totalPages: 1 },
    };
    coursesService.findAll.mockResolvedValue(result);
    const token = jwtService.sign({
      sub: 4,
      email: 'student@example.test',
      role: UserRole.STUDENT,
    });

    const response = await request(app!.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${token}`)
      .send({
        query:
          'query { courses(page: 1, limit: 5) { items { id title level } meta { total page limit totalPages } } }',
      })
      .expect(200);

    expect(response.body.errors).toBeUndefined();
    expect(response.body.data.courses).toEqual(result);
    expect(coursesService.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, limit: 5 }),
    );
  });

  it('uses the documented pagination defaults', async () => {
    coursesService.findAll.mockResolvedValue({
      items: [],
      meta: { total: 0, page: 1, limit: 10, totalPages: 0 },
    });
    const token = jwtService.sign({
      sub: 4,
      email: 'student@example.test',
      role: UserRole.STUDENT,
    });

    await request(app!.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${token}`)
      .send({ query: '{ courses { meta { page limit } } }' })
      .expect(200)
      .expect(({ body }) => {
        expect(body.errors).toBeUndefined();
        expect(body.data.courses.meta).toEqual({ page: 1, limit: 10 });
      });

    expect(coursesService.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, limit: 10 }),
    );
  });

  it('rejects pagination outside the REST API limit', async () => {
    const token = jwtService.sign({
      sub: 4,
      email: 'student@example.test',
      role: UserRole.STUDENT,
    });

    const response = await request(app!.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${token}`)
      .send({ query: '{ courses(limit: 51) { items { id } } }' })
      .expect(200);

    expect(response.body.errors).toBeDefined();
    expect(coursesService.findAll).not.toHaveBeenCalled();
  });

  it('does not expose internal resolver errors', async () => {
    coursesService.findAll.mockRejectedValueOnce(
      new Error('sensitive database failure'),
    );
    const token = jwtService.sign({
      sub: 4,
      email: 'student@example.test',
      role: UserRole.STUDENT,
    });

    const response = await request(app!.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${token}`)
      .send({ query: '{ courses { items { id } } }' })
      .expect(200);

    expect(response.body.errors[0]).toMatchObject({
      message: 'Internal server error',
      extensions: { code: 'INTERNAL_SERVER_ERROR' },
    });
    expect(JSON.stringify(response.body)).not.toContain(
      'sensitive database failure',
    );
  });

  it('applies the global request limit to GraphQL queries', async () => {
    coursesService.findAll.mockResolvedValue({
      items: [],
      meta: { total: 0, page: 1, limit: 10, totalPages: 0 },
    });
    const token = jwtService.sign({
      sub: 4,
      email: 'student@example.test',
      role: UserRole.STUDENT,
    });
    let lastResponse: request.Response | undefined;

    for (let attempt = 0; attempt < 21; attempt += 1) {
      lastResponse = await request(app!.getHttpServer())
        .post('/graphql')
        .set('Authorization', `Bearer ${token}`)
        .send({ query: '{ courses { meta { total } } }' })
        .expect(200);
    }

    expect(lastResponse?.body.errors).toBeDefined();
    expect(coursesService.findAll).toHaveBeenCalledTimes(20);
  });
});
