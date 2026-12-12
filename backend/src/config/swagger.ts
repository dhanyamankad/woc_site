import swaggerJsdoc from 'swagger-jsdoc';
import { env } from './env';

export const swaggerSpec = swaggerJsdoc({
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'MSTC Winter of Code 9.0 API',
      version: '1.0.0',
      description:
        'REST API for MSTC Winter of Code 9.0 — authentication, participant registration, domains, mentors, checkpoints, resources, evaluations, and admin workflows.'
    },
    servers: [
      {
        url: env.appOrigin,
        description: 'Configured application origin'
      }
    ],
    components: {
      securitySchemes: {
        cookieAuth: {
          type: 'apiKey',
          in: 'cookie',
          name: env.accessCookieName
        },
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT'
        }
      }
    }
  },
  apis: ['./src/modules/**/*.ts', './src/app.ts']
});
