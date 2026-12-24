import { Response } from 'express';
import crypto from 'crypto';
import { logger } from '../../core/logger';
import { RealtimeEvent } from './realtime.types';

interface RealtimeTicket {
  userId: string;
  expiresAt: number; // Date.now() + 30000 (30 segundos)
}

export class RealtimeService {
  // Conexões SSE ativas indexadas estritamente por userId
  private userClients: Map<string, Set<Response>> = new Map();

  // Tickets de conexão única para EventSource sem expor JWT na query string (30s TTL)
  private tickets: Map<string, RealtimeTicket> = new Map();

  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.startHeartbeat();
  }

  /**
   * Gera um ticket criptográfico de uso único para autenticação segura do SSE.
   * Evita a necessidade de expor o JWT em query string (mitiga riscos de log e histórico).
   */
  createTicket(userId: string): { ticket: string; expiresIn: number } {
    const ticket = `rtt_${crypto.randomUUID().replace(/-/g, '')}`;
    const expiresIn = 30; // 30 segundos
    const expiresAt = Date.now() + expiresIn * 1000;

    this.tickets.set(ticket, { userId, expiresAt });

    logger.debug({ userId, ticketPreview: `${ticket.substring(0, 8)}...` }, '[RealtimeService] Ticket SSE de uso único gerado.');

    return { ticket, expiresIn };
  }

  /**
   * Consome o ticket de forma atômica e de uso único.
   * Retorna o userId associado se válido e não expirado, removendo o ticket imediatamente.
   */
  consumeTicket(ticket: string): string | null {
    if (!ticket) return null;

    const data = this.tickets.get(ticket);
    if (!data) return null;

    // Remove imediatamente (uso único)
    this.tickets.delete(ticket);

    if (Date.now() > data.expiresAt) {
      logger.warn({ ticketPreview: `${ticket.substring(0, 8)}...` }, '[RealtimeService] Tentativa de uso de ticket SSE expirado.');
      return null;
    }

    return data.userId;
  }

  /**
   * Registra um novo cliente SSE associado ao seu userId.
   * Configura os cabeçalhos padrão de text/event-stream e escuta o encerramento da conexão.
   */
  addClient(userId: string, res: Response): void {
    if (!userId) {
      res.status(401).end();
      return;
    }

    // Configuração dos cabeçalhos HTTP padrão de Server-Sent Events (SSE)
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // Desativa buffering no Nginx
    res.flushHeaders?.();

    if (!this.userClients.has(userId)) {
      this.userClients.set(userId, new Set());
    }

    const clientSet = this.userClients.get(userId)!;
    clientSet.add(res);

    logger.info({ userId, activeClientsCount: clientSet.size }, '[RealtimeService] Cliente SSE conectado com sucesso.');

    // Evento inicial de boas-vindas
    this.sendToResponse(res, 'connected', {
      message: 'Canal de eventos realtime do INDEX conectado.',
      userId,
      timestamp: new Date().toISOString(),
    });

    // Limpeza ao fechar conexão (navegador fechou aba ou rede oscilou)
    res.on('close', () => {
      clientSet.delete(res);
      if (clientSet.size === 0) {
        this.userClients.delete(userId);
      }
      logger.info({ userId, activeClientsCount: clientSet.size }, '[RealtimeService] Conexão SSE encerrada.');
    });
  }

  /**
   * Transmite um evento em tempo real exclusivamente para as conexões ativas do operador informado.
   * Garante 100% de isolamento multi-tenant: zero cross-tenant leak.
   */
  broadcastToUser(userId: string, event: RealtimeEvent): void {
    const clients = this.userClients.get(userId);
    if (!clients || clients.size === 0) {
      logger.debug({ userId, eventType: event.type }, '[RealtimeService] Nenhum cliente SSE ativo para este operador no momento.');
      return;
    }

    logger.info(
      {
        userId,
        eventType: event.type,
        rideId: event.data.rideId,
        clientsCount: clients.size,
      },
      '[RealtimeService] Transmitindo evento SSE para conexões ativas do operador.'
    );

    for (const client of clients) {
      this.sendToResponse(client, event.type, event);
    }
  }

  /**
   * Envia string formatada no protocolo SSE:
   * event: <name>\n
   * data: <json>\n\n
   */
  private sendToResponse(res: Response, eventName: string, payload: any): void {
    try {
      res.write(`event: ${eventName}\n`);
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    } catch (err: any) {
      logger.warn({ error: err.message }, '[RealtimeService] Falha ao escrever dados na resposta SSE.');
    }
  }

  /**
   * Dispara pulso de heartbeat a cada 30s (:ping\n\n) para impedir timeout de proxies reversos.
   */
  private startHeartbeat(): void {
    this.heartbeatTimer = setInterval(() => {
      for (const [userId, clients] of this.userClients.entries()) {
        for (const client of clients) {
          try {
            client.write(':ping\n\n');
          } catch {
            clients.delete(client);
          }
        }
      }

      // Limpeza de tickets expirados
      const now = Date.now();
      for (const [ticket, data] of this.tickets.entries()) {
        if (now > data.expiresAt) {
          this.tickets.delete(ticket);
        }
      }
    }, 30000);

    if (this.heartbeatTimer.unref) {
      this.heartbeatTimer.unref();
    }
  }

  /**
   * Limpa todas as conexões e tickets (útil para testes unitários).
   */
  clear(): void {
    for (const clients of this.userClients.values()) {
      for (const client of clients) {
        try {
          client.end();
        } catch {}
      }
    }
    this.userClients.clear();
    this.tickets.clear();
  }
}

export const realtimeService = new RealtimeService();
