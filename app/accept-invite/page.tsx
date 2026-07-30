"use client";

import { Suspense } from "react";
import SetPassword from "@/components/SetPassword";

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={<div className="login-wrap"><span className="spinner" /></div>}>
      <SetPassword mode="invite" />
    </Suspense>
  );
}
