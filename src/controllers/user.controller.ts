import type { Request, Response } from "express";

export const createUser = (req: Request, res: Response) => {
  console.log(req);
};
