# TaskFlow – Distributed Team Collaboration Platform

Distributed Systems final project 2026/2027 · Arian Qamili (132036)

## Description

TaskFlow is a web platform where teams manage workspaces, projects and tasks.
Built as small microservices: API Gateway, Identity, Collaboration and
Notification services, each with its own PostgreSQL database, connected
through REST and RabbitMQ.

## Architecture

(diagram coming in docs/)

## Technologies

Node.js + Express, React, PostgreSQL, Prisma, RabbitMQ, Docker, JWT

## Run locally

1. Copy `.env.example` to `.env` and set the passwords
2. `docker compose up --build`
3. Gateway: http://localhost:8080/health

## Status

- [ ] Phase 1: Foundation
- [ ] Phase 2: Identity
- [ ] Phase 3: First end-to-end messaging slice
- [ ] Phase 4: Saga and real-time
- [ ] Phase 5: Testing and delivery
