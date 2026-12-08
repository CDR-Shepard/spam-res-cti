import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getEveryonesPicks, labelOfVoice, tallyPicks, voicePicksKeys } from '@/lib/voice-picker';

/** Admins: which voices are ahead, and who starred which. Read fresh each time the page opens and after the admin's own star. */
export function EveryonesPicks() {
  const everyone = useQuery({ queryKey: voicePicksKeys.everyone, queryFn: getEveryonesPicks, retry: false });
  const people = everyone.data ?? [];
  const tally = tallyPicks(people);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Everyone’s picks</CardTitle>
        <CardDescription>Only admins see this. It updates as people star voices; reload to see the latest.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {everyone.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
        {everyone.isError && <p role="alert" className="text-sm text-destructive">Everyone’s picks could not be loaded. Reload the page.</p>}
        {everyone.isSuccess && people.length === 0 && <p className="text-sm text-muted-foreground">Nobody has starred a voice yet.</p>}
        {tally.length > 0 && (
          <ol aria-label="Most starred voices" className="space-y-1 text-sm">
            {tally.map((v) => (
              <li key={v.id} className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-border/60 py-1.5 last:border-b-0">
                <span className="font-medium">{v.label}</span>
                <span className="text-muted-foreground tabular-nums">{v.count} {v.count === 1 ? 'star' : 'stars'}</span>
              </li>
            ))}
          </ol>
        )}
        {people.length > 0 && (
          <Table aria-label="Who starred which">
            <TableHeader><TableRow><TableHead>Person</TableHead><TableHead>Starred, in their order</TableHead></TableRow></TableHeader>
            <TableBody>
              {people.map((p) => (
                <TableRow key={p.userId}>
                  <TableCell className="align-top">
                    <span className="block font-medium">{p.displayName ?? p.email}</span>
                    {p.displayName && <span className="block text-[13px] text-muted-foreground">{p.email}</span>}
                  </TableCell>
                  <TableCell className="align-top whitespace-normal">{p.picks.map(labelOfVoice).join(', ')}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
