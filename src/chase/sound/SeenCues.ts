const MEMORY = 48;

export class SeenCues {
  private readonly ids = new Int32Array(MEMORY).fill(-1);
  private next = 0;

  admit(id: number): boolean {
    if (this.ids.includes(id)) return false;

    this.ids[this.next] = id;
    this.next = (this.next + 1) % MEMORY;

    return true;
  }

  clear(): void {
    this.ids.fill(-1);
    this.next = 0;
  }
}
