import { InvalidPageRequestError } from './errors';

/**
 * Immutable pagination Value Object (0-based pageNumber, pageSize 1..100).
 */
export class PageRequest {
  public static readonly DEFAULT_PAGE_NUMBER = 0;
  public static readonly DEFAULT_PAGE_SIZE = 20;
  public static readonly MIN_PAGE_SIZE = 1;
  public static readonly MAX_PAGE_SIZE = 100;

  public readonly pageNumber: number;
  public readonly pageSize: number;

  private constructor(pageNumber: number, pageSize: number) {
    this.pageNumber = pageNumber;
    this.pageSize = pageSize;
  }

  public static create(
    pageNumber: number = PageRequest.DEFAULT_PAGE_NUMBER,
    pageSize: number = PageRequest.DEFAULT_PAGE_SIZE,
  ): PageRequest {
    if (
      typeof pageNumber !== 'number' ||
      !Number.isInteger(pageNumber) ||
      pageNumber < 0
    ) {
      throw new InvalidPageRequestError(
        'Page number must be a non-negative integer',
      );
    }
    if (
      typeof pageSize !== 'number' ||
      !Number.isInteger(pageSize) ||
      pageSize < PageRequest.MIN_PAGE_SIZE ||
      pageSize > PageRequest.MAX_PAGE_SIZE
    ) {
      throw new InvalidPageRequestError(
        `Page size must be an integer between ${PageRequest.MIN_PAGE_SIZE} and ${PageRequest.MAX_PAGE_SIZE} inclusive`,
      );
    }
    const normalizedPageNumber = pageNumber === 0 ? 0 : pageNumber;
    return new PageRequest(normalizedPageNumber, pageSize);
  }

  public static reconstitute(pageNumber: number, pageSize: number): PageRequest {
    return PageRequest.create(pageNumber, pageSize);
  }

  public get offset(): number {
    return this.pageNumber * this.pageSize;
  }

  public equals(other: PageRequest): boolean {
    return (
      this.pageNumber === other.pageNumber && this.pageSize === other.pageSize
    );
  }
}
