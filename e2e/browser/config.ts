/**
 * Where Atlas, Iris and the services the suite calls itself are: the local
 * defaults of `pnpm start:dev`, or the environment's.
 */
const url = (name: string, fallback: string) =>
  (process.env[name] ?? fallback).replace(/\/+$/, '');

export const browserConfig = {
  atlas: url('ATLAS_URL', 'http://localhost:3012'),
  iris: url('IRIS_URL', 'http://localhost:3010'),
  pistis: url('PISTIS_URL', 'http://localhost:3003'),
  pylon: url('PYLON_URL', 'http://localhost:3011'),
  agora: url('AGORA_URL', 'http://localhost:3008'),
  operatorClientId: process.env.E2E_OPERATOR_CLIENT_ID ?? 'operator',
  operatorClientSecret:
    process.env.E2E_OPERATOR_CLIENT_SECRET ?? 'operator-dev-secret',
};
