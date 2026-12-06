import Link from 'next/link';
import { Gate } from '@/components/gate';

export default function NotFound() {
  return (
    <Gate>
      <h1>Page not found</h1>
      <p>It may have moved, or you may not have access to it.</p>
      <Link className="button primary" href="/">
        Go to Onside Hub
      </Link>
    </Gate>
  );
}
