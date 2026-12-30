import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { ProblemException } from '../http/problem.exception.js';
import { ACCESS_CHANGED, AccessChanges } from './access-changes.js';
import { ACCESS_METADATA, type AccessRule } from './decorators.js';
import { PermissionEvaluator } from './permission-evaluator.js';
import { isProjectPermission } from './permissions.js';
import type { Principal } from './principal.js';
import { currentRequestContext } from './request-context.js';
import { TokenVerifier } from './token-verifier.js';

interface AuthRequest {
  headers: Record<string, string | string[] | undefined>;
  params: Record<string, string | undefined>;
  principal?: Principal;
}

/**
 * The global guard (docs/identity.md, Enforcement), in three steps:
 *
 * 1. **Authentication:** a valid Pistis bearer token (401 otherwise). With
 *    `AccessChangesModule`, a user's or service account's token issued
 *    before Polis revoked or changed its access in the token's
 *    organization is refused with a 403 (`ACCESS_CHANGED`): a client gets
 *    a fresh token (Pistis refuses one to a principal no longer a member)
 *    and tries again.
 * 2. **Tenancy:** an `:organizationId` in the route must be the token's
 *    organization, for a task token a `:projectId` its project, and for
 *    a token limited to agents an `:agentId` one of them. A mismatch is a
 *    404, so other tenants' IDs aren't confirmed to exist.
 * 3. **Permission:** the route's `@RequirePermission` (a missing project
 *    permission is a 404 when the project isn't visible at all, else 403),
 *    or `@PlatformAccess` for platform services.
 *
 * Fails closed: a route without `@Public`, `@Authenticated`,
 * `@RequirePermission` or `@PlatformAccess` is refused.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = new Logger(AuthGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly verifier: TokenVerifier,
    private readonly evaluator: PermissionEvaluator,
    @Optional() private readonly accessChanges?: AccessChanges,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }
    const rule = {
      ...this.reflector.get<AccessRule | undefined>(
        ACCESS_METADATA,
        context.getClass(),
      ),
      ...this.reflector.get<AccessRule | undefined>(
        ACCESS_METADATA,
        context.getHandler(),
      ),
    };
    if (rule.public) {
      return true;
    }
    if (!rule.authenticated && !rule.permission && !rule.platform) {
      this.logger.error(
        `${context.getClass().name}.${context.getHandler().name} declares no access rule`,
      );
      throw new ForbiddenException('This route declares no access rule');
    }

    const request = context.switchToHttp().getRequest<AuthRequest>();
    const { principal, token } = await this.authenticate(request);
    if (this.accessChanges?.isStale(principal)) {
      throw new ProblemException(
        403,
        ACCESS_CHANGED,
        'Your access changed after this token was issued: get a new token',
      );
    }
    request.principal = principal;
    const requestContext = currentRequestContext();
    if (requestContext) {
      requestContext.principal = principal;
      requestContext.token = token;
    }

    if (principal.subType === 'service' && principal.organizationId === null) {
      return this.platform(rule, principal);
    }
    this.tenancy(request.params, principal);
    this.permission(rule, request.params, principal);
    if (rule.recentSignIn) {
      checkRecentSignIn(principal, rule.recentSignIn);
    }
    return true;
  }

  private async authenticate(
    request: AuthRequest,
  ): Promise<{ principal: Principal; token: string }> {
    const header = request.headers.authorization;
    const value = Array.isArray(header) ? header[0] : header;
    const match = value
      ? /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/i.exec(value)
      : null;
    if (!match) {
      throw new UnauthorizedException('A bearer token is required');
    }
    try {
      return {
        principal: await this.verifier.verify(match[1]),
        token: match[1],
      };
    } catch {
      throw new UnauthorizedException('The token is invalid or expired');
    }
  }

  private platform(rule: AccessRule, principal: Principal): boolean {
    if (rule.recentSignIn) {
      throw new ForbiddenException('Only people may do this');
    }
    if (
      rule.platform &&
      this.evaluator.hasPlatformPermission(principal, rule.platform)
    ) {
      return true;
    }
    if (rule.authenticated && !rule.permission && !rule.platform) {
      return true;
    }
    throw new ForbiddenException(
      'Platform services need a platform permission for this',
    );
  }

  private tenancy(params: AuthRequest['params'], principal: Principal): void {
    const organizationId = params.organizationId;
    if (
      organizationId !== undefined &&
      organizationId !== principal.organizationId
    ) {
      throw new NotFoundException(`Organization ${organizationId} not found`);
    }
    const projectId = params.projectId;
    if (
      projectId !== undefined &&
      principal.projectId !== null &&
      projectId !== principal.projectId
    ) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }
    // A token from an API key naming agents reaches only those
    // (docs/agent-calls.md).
    const agentId = params.agentId;
    if (
      agentId !== undefined &&
      principal.agentIds &&
      !principal.agentIds.includes(agentId)
    ) {
      throw new NotFoundException(`Agent ${agentId} not found`);
    }
  }

  private permission(
    rule: AccessRule,
    params: AuthRequest['params'],
    principal: Principal,
  ): void {
    if (!rule.permission) {
      if (rule.authenticated) {
        return;
      }
      // Only @PlatformAccess: not for organization tokens.
      throw new ForbiddenException('Only platform services may do this');
    }
    const { name, project } = rule.permission;
    if (!isProjectPermission(name)) {
      if (!this.evaluator.hasOrganizationPermission(principal, name)) {
        throw new ForbiddenException(`Missing permission ${name}`);
      }
      return;
    }

    const projectId = project ? params[project] : undefined;
    if (!projectId) {
      throw new Error(
        `@RequirePermission('${name}') needs { project: '<route parameter>' }`,
      );
    }
    if (
      !this.evaluator.hasProjectPermission(principal, projectId, 'project:read')
    ) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }
    if (!this.evaluator.hasProjectPermission(principal, projectId, name)) {
      throw new ForbiddenException(`Missing permission ${name}`);
    }
  }
}

/** `docs/mfa.md`, Fresh sign-in: a sign-in this recent, and with a second factor when asked. */
export const REAUTHENTICATION_REQUIRED = 'REAUTHENTICATION_REQUIRED';

export function checkRecentSignIn(
  principal: Principal,
  rule: { maxAgeSeconds: number; mfa: boolean },
  now: number = Date.now(),
): void {
  if (principal.subType !== 'user' || principal.actor) {
    throw new ForbiddenException('Only people may do this');
  }
  const age =
    principal.authTime === undefined
      ? Number.POSITIVE_INFINITY
      : Math.floor(now / 1000) - principal.authTime;
  const factorMissing = rule.mfa && !principal.amr?.includes('mfa');
  if (age > rule.maxAgeSeconds || factorMissing) {
    throw new ProblemException(
      401,
      REAUTHENTICATION_REQUIRED,
      factorMissing
        ? 'Sign in again with your second factor to do this'
        : 'Sign in again to do this: your last sign-in is too long ago',
      { maxAge: rule.maxAgeSeconds, mfa: rule.mfa },
    );
  }
}
