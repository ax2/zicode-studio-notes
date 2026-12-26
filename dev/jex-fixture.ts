export const id = (i: number) => i.toString(16).padStart(32, "0");
export type Member = [path: string, data: string | Uint8Array, type?: string];

export function tar(...members: Member[]) {
  const parts: Uint8Array[] = [];
  for (const [name, content, kind = "0"] of members) {
    const data = Buffer.from(content);
    const header = Buffer.alloc(512);
    header.write(name);
    header.write(data.length.toString(8).padStart(11, "0"), 124);
    header.fill(32, 148, 156);
    header.write(kind, 156);
    const checksum = header.reduce((sum, byte) => sum + byte, 0);
    header.write(checksum.toString(8).padStart(6, "0") + "\0 ", 148);
    parts.push(header, data, Buffer.alloc((512 - data.length % 512) % 512));
  }
  return Buffer.concat([...parts, Buffer.alloc(1024)]);
}

export function item(key: number, type: number, display: string, properties = ""): Member {
  return [id(key) + ".md", (display && display + "\r\n\r\n") + "id: " + id(key) + "\r\n" + properties + "type_: " + type + "\r\n"];
}
