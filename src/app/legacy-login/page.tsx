import HomePage from "../page";

export default function LegacyLoginPage() {
  return <HomePage initialAuthMode="login" redirectAfterAuth="/auth/signup" />;
}
