export type ServiceStatus = 'ok' | 'degraded' | 'unavailable';

export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: ApiErrorPayload;
  requestId?: string;
  timestamp: string;
}

export interface DependencyCheckStatus {
  status: ServiceStatus | 'disabled';
  latencyMs?: number;
}

export interface HealthCheckResponse {
  service: string;
  version: string;
  status: ServiceStatus;
  environment: string;
  uptimeSeconds: number;
  timestamp: string;
  checks?: Record<string, DependencyCheckStatus>;
}
