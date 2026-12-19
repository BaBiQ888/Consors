/// <reference path="../../dist/types/worker-contracts.d.ts" />
// Only type declarations are shared. Node loads the generated ESM bundle.
export * from 'shared/application/execution'
export type { TeamTicket, TeamDelivery, TeamStatus } from 'shared/domain/platform/backgroundTeams'
export type { Profile } from 'shared/domain/employees/agent'
export type { ModelRequest, Generator } from 'shared/domain/employees/pi'
export type { Work, Output, Usage, Material, Scope } from 'shared/domain/platform/work'
import type { Profile } from 'shared/domain/employees/agent'
export function validAgent(value: unknown): value is Profile
import type { AssignmentPlan, Delegation, Style } from 'shared/domain/office/people'
export type { AssignmentPlan, Delegation, Style }
export function validDelegation(value: unknown, owner: string): value is Delegation
export function validPlan(value: unknown, owner: string): value is AssignmentPlan
export function validStyle(value: unknown): value is Style
export function prepareTeam(ticket: unknown, company: string): import('shared/domain/office/model').Company
