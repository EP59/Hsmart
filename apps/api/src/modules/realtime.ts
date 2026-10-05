import { Inject, OnModuleDestroy } from '@nestjs/common';
import { WebSocketGateway, WebSocketServer, OnGatewayInit } from '@nestjs/websockets';
import { Server } from 'socket.io';
import { Database } from './database';
import { AuthService } from './auth';
import { settings } from '../config';

@WebSocketGateway({ cors: { origin: settings.allowedOrigins, credentials: true } })
export class RealtimeGateway implements OnGatewayInit, OnModuleDestroy {
  @WebSocketServer() server!: Server;
  private timer?: NodeJS.Timeout;
  private busy = false;
  constructor(
    @Inject(Database) private db: Database,
    @Inject(AuthService) private auth: AuthService,
  ) {}
  afterInit(server: Server) {
    server.use(async (socket, next) => {
      try {
        if (!settings.allowedOrigins.includes(socket.handshake.headers.origin || ''))
          throw new Error('Origen no permitido');
        const token = socket.handshake.headers.cookie
          ?.split(';')
          .map((s) => s.trim())
          .find((s) => s.startsWith('hsmart_session='))
          ?.slice(15);
        socket.data.user = await this.auth.verify(token);
        socket.data.token = token;
        next();
      } catch {
        next(new Error('Sesión no válida'));
      }
    });
    this.timer = setInterval(() => void this.flush(), 750);
  }
  private async flush() {
    if (this.busy) return;
    this.busy = true;
    try {
      const events = await this.db.query(
        `SELECT id,type,entity_id AS "entityId",occurred_at AS "occurredAt" FROM outbox WHERE published_at IS NULL ORDER BY occurred_at LIMIT 100`,
      );
      if (!events.length) return;
      for (const socket of this.server.sockets.sockets.values()) {
        try {
          const user = await this.auth.verify(socket.data.token);
          for (const event of events) {
            if (user.role !== 'cleaning' || event.type === 'bed.updated')
              socket.emit('hospital.changed', event);
          }
        } catch {
          socket.disconnect(true);
        }
      }
      await this.db.query('UPDATE outbox SET published_at=NOW() WHERE id=ANY($1::uuid[])', [
        events.map((e) => e.id),
      ]);
    } catch {
      console.error('No se pudieron publicar eventos; se reintentará.');
    } finally {
      this.busy = false;
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
}
