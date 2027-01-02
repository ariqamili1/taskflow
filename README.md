# TaskFlow – Distributed Team Collaboration Platform

Distributed Systems final project 2026/2027 · Arian Qamili (132036)

## Description

TaskFlow is a web platform where teams manage workspaces, projects and tasks.
It has an API Gateway and Identity, Collaboration and Notification services,
each service with its own PostgreSQL database, connected through REST and
RabbitMQ.

## Technologies

Node.js + Express, PostgreSQL, Prisma, RabbitMQ, Docker, JWT

## Run locally

1. Copy `.env.example` to `.env` and set the values
2. `docker compose up --build`
3. Gateway: http://localhost:8080/health

## Documentation

See the `docs/` folder.

## Status

- [ ] Phase 1: Foundation (cloud deployment pending)
- [x] Phase 2: Identity
- [x] Phase 3: First end-to-end messaging slice
- [ ] Phase 4: Saga and real-time
- [ ] Phase 5: Testing and delivery
