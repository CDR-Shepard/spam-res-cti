import { useQuery } from '@tanstack/react-query';
import { getConnection, outreachKeys } from './outreach-api';

/** Pages that read from or act on Salesforce: they wait while the workspace's connection is off (it is being moved to the new CRM, crm1). */
const SALESFORCE_PATHS = ['/campaigns', '/review', '/sellers', '/test-record'] as const;

export function needsSalesforce(pathname: string): boolean {
  return SALESFORCE_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * true only when the server has answered that the workspace's Salesforce connection is not working. While the
 * answer is loading, or if it fails, this is false: a notice must never claim an outage nobody has confirmed.
 */
export function useSalesforceDown(): boolean {
  const connection = useQuery({ queryKey: outreachKeys.connection, queryFn: getConnection, retry: false, staleTime: 60_000 });
  return connection.isSuccess && !connection.data.connected;
}
