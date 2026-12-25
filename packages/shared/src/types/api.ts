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
  timestamp: string;
}

export interface HealthCheckResponse {
  service: string;
  version: string;
  status: ServiceStatus;
  environment: string;
  uptimeSeconds: number;
  timestamp: string;
}
