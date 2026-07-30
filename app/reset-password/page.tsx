"use client";

import { Suspense } from "react";
import SetPassword from "@/components/SetPassword";

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="login-wrap"><span className="spinner" /></div>}>
      <SetPassword mode="reset" />
    </Suspense>
  );
}
