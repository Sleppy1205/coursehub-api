import type { GraphQLFormattedError } from 'graphql';

export function formatGraphqlError(
  error: GraphQLFormattedError,
): GraphQLFormattedError {
  if (error.extensions?.code === 'INTERNAL_SERVER_ERROR') {
    return {
      message: 'Internal server error',
      extensions: { code: 'INTERNAL_SERVER_ERROR' },
    };
  }
  return error;
}
