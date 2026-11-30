import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <div className="py-20 text-center">
      <h1 className="text-2xl font-semibold text-slate-900">Page not found</h1>
      <Link to="/" className="mt-3 inline-block text-sm font-medium text-accent-strong hover:underline">Back to dashboard</Link>
    </div>
  );
}
