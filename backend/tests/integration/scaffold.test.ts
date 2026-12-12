import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';

describe('Backend scaffold smoke tests', () => {
  const app = createApp();

  it('GET /api/health returns 200 ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('mstc-woc-9-backend');
  });

  it('GET / serves unmodified woc_2.4.html on same origin', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.text).toContain('Winter of Code | MSTC');
  });

  it('GET /api/nonexistent returns structured 404 JSON', async () => {
    const res = await request(app).get('/api/nonexistent');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: 'API endpoint not found.',
      code: 'NOT_FOUND'
    });
  });

  it('GET /api/docs.json returns OpenAPI specification', async () => {
    const res = await request(app).get('/api/docs.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(res.body.info.title).toBe('MSTC Winter of Code 9.0 API');
  });
});
