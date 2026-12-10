import { writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function mark(directory: string, name: string): Promise<void> {
  await writeFile(join(directory, name), "");
}
