import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
app.use(express.json());
app.use(cors());

const PORT = process.env.PORT || 4000;

import authRoutes from './routes/authRoutes';

app.use('/api/auth', authRoutes);

app.get('/', (req, res) => {
  res.json({ message: 'Congix ID API is running' });
});

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
