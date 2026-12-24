import type { FullConfig, Reporter, Suite, TestCase, TestResult } from "@playwright/test/reporter"
import { done, plan, skip } from "./steps.ts"

export default class StepsReporter implements Reporter {
  onBegin(_: FullConfig, suite: Suite): void {
    plan(suite.allTests().length)
  }
  onTestEnd(test: TestCase, result: TestResult): void {
    if (result.status === "skipped") {
      plan(-1)
      skip(test.title)
    } else if (test.outcome() === "expected") done()
  }
}
