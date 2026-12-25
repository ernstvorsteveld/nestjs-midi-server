import { PageRequest } from '../../../domain/model/shared/page-request.vo';

/**
 * Minimal shared paginated read contract extended by command repositories to support startup replay.
 */
export interface PendingCommandRepository<TCommand> {
  findPending(page: PageRequest): Promise<ReadonlyArray<TCommand>>;
}
