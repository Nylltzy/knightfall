export type RealtimeMember = {
  connectionId: string
  userId: string
  data: unknown
}

export type RealtimeMessage =
  | {
      type: 'ready'
      room: string
      userId: string
      connectionId: string
      expiresAt: number
      expiresInMs: number
    }
  | { type: 'presence'; members: RealtimeMember[] }
  | {
      type: 'broadcast'
      event: string
      data: unknown
      userId: string | null
      connectionId: string | null
    }

export type RealtimeStatus =
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'unauthorized'
  | 'closed'

export type RealtimeClient = {
  broadcast(event: string, data: unknown): boolean
  presence(data: unknown): boolean
  close(): void
}

export function connectRealtime(options: {
  ticketUrl?: string
  room: string
  getAuthToken?: () => string | null
  onMessage?: (message: RealtimeMessage) => void
  onStatus?: (status: RealtimeStatus) => void
  websocketUrl?: (url: string) => string
}): RealtimeClient
