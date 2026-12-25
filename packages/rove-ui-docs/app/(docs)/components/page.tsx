import { ComponentsIndex, componentsMetadata } from "@/components/site/components-index"

export const metadata = componentsMetadata("en")

export default function ComponentsPage() {
  return <ComponentsIndex lang="en" />
}
